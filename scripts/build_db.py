"""Wachsende Datenbank neben der Watchlist.

  python scripts/build_db.py --wachsen   nimmt die nächsten Titel aus config/universum.json in config/datenbank.json auf
                                         (von Hand gestartet, .github/workflows/datenbank.yml)
  python scripts/build_db.py --basis     Tagesverlauf, Trend, Volatilität, Analystendaten (reihum) und die stärksten
                                         Zusammenhänge je Titel -> site/db/b0.json … b31.json (bei jedem Lauf der Datenbank)
  python scripts/build_db.py --kurse     aktuelle Kurse für alle Titel der Datenbank -> site/datenbank.json (alle 15 Minuten)

Auswahl beim Wachsen: pro Lauf `pro_lauf` Titel im Verhältnis `anteil` (USA, Asien, Schweiz), innerhalb eines Markts
die Titel mit dem höchsten Handelsvolumen der letzten 20 Tage, bis insgesamt `max` Titel erreicht sind.
Datenquelle Kurse: Yahoo Finance über yfinance (ohne Key).
"""
import json
import math
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DBCFG = ROOT / "config" / "datenbank.json"
UNI = ROOT / "config" / "universum.json"
CONFIG = ROOT / "config" / "watchlist.json"
SITE = ROOT / "site"
LIST = SITE / "datenbank.json"
CHUNKS = SITE / "db"
NCH = 32
NOW = datetime.now(timezone.utc)
log = bk.log
# Nur für die Rangfolge nach Handelsvolumen, darum grobe Kurse genügen
FX_USD = {"USD": 1, "CHF": 1.25, "EUR": 1.16, "GBP": 1.33, "GBp": 0.0133, "JPY": 0.0066, "HKD": 0.128, "CNY": 0.14,
          "KRW": 0.00071, "TWD": 0.031, "INR": 0.0114, "SGD": 0.77}
DEFAULT = {"_hinweis": "Wachsende Datenbank. Wird ergänzt, wenn .github/workflows/datenbank.yml von Hand gestartet wird. "
                       "max = Obergrenze aller Titel inklusive Watchlist, pro_lauf = neue Titel pro Lauf (wenn beim Start keine Anzahl gewählt wird), anteil = Verhältnis der Märkte.",
           "max": 3000, "pro_lauf": 300, "anteil": {"us": 0.42, "asia": 0.42, "ch": 0.16}, "ohne_daten": [], "titel": []}


def chunk_of(sym):
    h = 0
    for ch in sym:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % NCH


def load_db():
    db = bk.load_json(DBCFG) or {}
    db["_hinweis"] = DEFAULT["_hinweis"]
    for k, v in DEFAULT.items():
        db.setdefault(k, v if not isinstance(v, (list, dict)) else json.loads(json.dumps(v)))
    return db


def save_db(db):
    head = {k: v for k, v in db.items() if k not in ("titel", "ohne_daten")}
    txt = json.dumps(head, ensure_ascii=False, indent=1)[:-2]
    txt += ',\n "ohne_daten": ' + json.dumps(sorted(set(db["ohne_daten"])), ensure_ascii=False)
    txt += ',\n "titel": [\n' + ",\n".join("  " + json.dumps(t, ensure_ascii=False) for t in db["titel"]) + "\n ]\n}\n"
    DBCFG.write_text(txt, encoding="utf-8")


def core_count():
    cfg = bk.load_json(CONFIG) or {}
    return sum(1 for i in cfg.get("items", []) if i.get("yq")) + len(cfg.get("quotes_extra", [])) + int(cfg.get("adaptive_size", 0)) \
        + int(cfg.get("crypto_count", 3))


# ---------------------------------------------------------------- Wachsen
def quotas(n, share, avail):
    q = {m: int(round(n * share.get(m, 0))) for m in avail}
    diff = n - sum(q.values())
    for m in sorted(avail, key=lambda m: -share.get(m, 0)):
        if diff == 0:
            break
        q[m] += 1 if diff > 0 else -1
        diff += -1 if diff > 0 else 1
    for _ in range(4):  # Märkte ohne genug Vorrat geben ihre Plätze an die anderen ab
        extra = 0
        for m in q:
            if q[m] > avail[m]:
                extra += q[m] - avail[m]
                q[m] = avail[m]
        if not extra:
            break
        rest = [m for m in q if avail[m] > q[m]]
        if not rest:
            break
        tot = sum(share.get(m, 0) for m in rest) or 1
        for m in rest:
            q[m] += int(math.ceil(extra * share.get(m, 0) / tot))
    over = sum(q.values()) - n
    for m in sorted(q, key=lambda m: -q[m]):
        if over <= 0:
            break
        cut = min(over, q[m])
        q[m] -= cut
        over -= cut
    return q


BOERSE = {"SS": "CN", "SZ": "CN", "NS": "IN", "BO": "IN", "KS": "KR", "KQ": "KR", "TW": "TW", "TWO": "TW"}
CAP_RANG = {"M": 0, "L": 1, "m": 2, "s": 3}


def interleave(cands):
    """Grösste Firmen zuerst und die Länder abwechselnd, damit jeder Lauf ganz Asien abdeckt und nicht nur eine Börse."""
    groups = {}
    for c in cands:
        land = c["id"].rsplit(".", 1)[1] if "." in c["id"] else "US"
        groups.setdefault(CAP_RANG.get(c.get("cap"), 4), {}).setdefault(BOERSE.get(land, land), []).append(c)
    out = []
    for rang in sorted(groups):
        lists = list(groups[rang].values())
        for k in range(max(len(x) for x in lists)):
            out += [x[k] for x in lists if k < len(x)]
    return out


def grow():
    db, uni = load_db(), bk.load_json(UNI)
    if not uni:
        log("config/universum.json fehlt, nichts zu tun.")
        return
    room = int(db["max"]) - core_count() - len(db["titel"])
    n = min(int(os.environ.get("ANZAHL") or db["pro_lauf"]), room)  # ANZAHL: beim Start von Hand gewählt
    if n <= 0:
        log(f"Datenbank voll: {len(db['titel'])} Titel plus Watchlist, Obergrenze {db['max']}.")
        return
    have = {t["id"] for t in db["titel"]} | set(db["ohne_daten"])
    pool = {m: interleave([e for e in v if e["id"] not in have]) for m, v in uni["titel"].items()}
    q = quotas(n, db["anteil"], {m: len(v) for m, v in pool.items()})
    log(f"Wachsen um {n}: {q}")
    today = NOW.date().isoformat()
    added, bad = [], []
    for m, need in q.items():
        if need <= 0:
            continue
        cands, got, start = pool[m], [], 0
        while len(got) < need and start < len(cands):
            step = max(need * 3, 90)
            batch = cands[start:start + step]
            start += step
            frames = bk.download([c["id"] for c in batch], retry=False, period="1mo", interval="1d")
            if not frames:  # Yahoo antwortet gar nicht: nichts als "ohne Daten" markieren, nächster Lauf versucht es wieder
                log(f"  {m}: Yahoo liefert keine Kurse, Abbruch für diesen Markt")
                break
            scored = []
            for c in batch:
                f = frames.get(c["id"])
                if f is None or "Volume" not in f:
                    bad.append(c["id"])
                    continue
                f = f.dropna(subset=["Close"])
                dv = float((f["Close"].astype(float) * f["Volume"].astype(float).fillna(0)).tail(20).median()) if len(f) else 0
                if len(f) < 8 or not dv > 0:
                    bad.append(c["id"])
                    continue
                scored.append((dv * FX_USD.get(c.get("cur") or "USD", 1), c))
            scored.sort(key=lambda x: -x[0])
            for dv, c in scored[:need - len(got)]:
                got.append(dict(c, m=m, dv=int(dv), seit=today))
        added += got
        log(f"  {m}: {len(got)} von {need} aufgenommen, z. B. {', '.join(g['n'] for g in got[:5])}")
    db["titel"] += added
    db["ohne_daten"] += bad
    db["stand"] = NOW.isoformat(timespec="seconds")
    save_db(db)
    log(f"Datenbank: {len(db['titel'])} Titel ({len(added)} neu, {len(bad)} ohne Kursdaten übersprungen)")


# ---------------------------------------------------------------- Basis
def load_chunks():
    out = {}
    for k in range(NCH):
        d = bk.load_json(CHUNKS / f"b{k}.json")
        if isinstance(d, dict):
            out.update(d.get("items", {}))
    return out


def info_for(sym):
    import yfinance as yf
    try:
        info = yf.Ticker(sym).info or {}
    except Exception as e:
        log(f"Info-Fehler {sym}: {e}")
        return None
    if len(info) < 5:
        return None
    n = info.get("numberOfAnalystOpinions") or 0
    an = {"rec": bk.rec_de(info.get("recommendationKey")), "mean": info.get("recommendationMean"), "n": n,
          "tMean": info.get("targetMeanPrice"), "tHigh": info.get("targetHighPrice"), "tLow": info.get("targetLowPrice")}
    return {"cur": info.get("currency"), "an": an if (n or an["tMean"]) else None, "kz": bk.kennzahlen(info)}


def corr_links(ids_db, weekly, core_frames):
    """Stärkste Zusammenhänge je Datenbank-Titel mit allen Titeln (Watchlist und Datenbank), Wochenrenditen 3 Jahre."""
    W = {}
    for sym, w in list(weekly.items()) + list(core_frames.items()):
        w = w["Close"].astype(float)
        w = w[w > 0]
        w.index = bk.week_start(w.index)
        w = w[~w.index.duplicated(keep="last")]
        if len(w) >= 40:
            W[sym] = w
    if len(W) < 10:
        return {}
    R = np.log(pd.DataFrame(W).sort_index()).diff().iloc[1:]
    R = R[R.index >= (NOW - timedelta(days=3 * 365)).replace(tzinfo=None)]
    cols = list(R.columns)
    X = R.values.astype(np.float64)
    M = ~np.isnan(X)
    mu = np.nanmean(X, axis=0)
    sd = np.nanstd(X, axis=0)
    sd[~(sd > 0)] = np.nan
    Z = np.where(M, (X - mu) / sd, 0.0)
    Mf = M.astype(np.float64)
    pos = {c: i for i, c in enumerate(cols)}
    rows = [pos[s] for s in ids_db if s in pos]
    if not rows:
        return {}
    num = Z[:, rows].T @ Z            # (Datenbank x alle)
    cnt = Mf[:, rows].T @ Mf
    with np.errstate(invalid="ignore", divide="ignore"):
        C = np.where(cnt >= 52, num / np.maximum(cnt, 1), np.nan)
    out = {}
    for r_i, col_i in enumerate(rows):
        row = C[r_i].copy()
        row[col_i] = np.nan
        ok = np.where(np.isfinite(row))[0]
        if not len(ok):
            continue
        order = ok[np.argsort(-row[ok])]
        p = [[cols[j], int(round(float(np.clip(row[j], -1, 1)) * 100))] for j in order[:8] if row[j] > 0.2]
        nn = [[cols[j], int(round(float(np.clip(row[j], -1, 1)) * 100))] for j in order[::-1][:4] if row[j] < -0.1]
        out[cols[col_i]] = {"p": p, "n": nn, "w": int(cnt[r_i, col_i])}
    return out


def build_basis():
    db = load_db()
    titles = db["titel"]
    CHUNKS.mkdir(parents=True, exist_ok=True)
    if not titles:
        for k in range(NCH):
            (CHUNKS / f"b{k}.json").write_text(json.dumps({"items": {}}), encoding="utf-8")
        log("Datenbank noch leer.")
        return
    prev = load_chunks()
    syms = [t["id"] for t in titles]
    t0 = time.time()
    frames = bk.download(syms, period="2y", interval="1d")
    log(f"Datenbank Tagesverlauf: {len(frames)} von {len(syms)} ({time.time() - t0:.0f} s)")
    if len(frames) < len(syms) * 0.4 and prev:
        log("Zu wenige Kurse von Yahoo, die alte Datenbank-Basis bleibt.")
        return
    recs = {}
    for t in titles:
        sym, old = t["id"], prev.get(t["id"], {})
        df = frames.get(sym)
        if df is None:
            if old:
                recs[sym] = dict(old, stale=True)
            continue
        df = bk.to_utc_index(df)
        s = df["Close"].astype(float)
        s = s[s > 0]
        if len(s) < 5:
            continue
        one = s[s.index >= (NOW - timedelta(days=372))]
        d0 = int(one.index[0].timestamp() // 86400) if len(one) else 0
        rec = {"daily": {"d0": d0, "t": [int(ts.timestamp() // 86400) - d0 for ts in one.index], "c": [bk.rnd(v) for v in one.values]}}
        lr = np.diff(np.log(s.values))
        rec["vol30"] = round(float(np.std(lr[-30:], ddof=1) * math.sqrt(252) * 100), 1) if len(lr) >= 20 else None
        rec["dvol"] = round(float(np.std(lr[-60:], ddof=1)), 5) if len(lr) >= 20 else None
        rec["trend"] = bk.trend(s.values)
        for k in ("an", "cur", "links", "since", "anT", "kz"):
            if old.get(k) is not None:
                rec[k] = old[k]
        recs[sym] = rec
    # Analystendaten reihum: pro Lauf ein Teil, damit Yahoo nicht bremst
    per = int(db.get("info_pro_lauf", 250))
    order = sorted(recs, key=lambda s: recs[s].get("anT") or "")
    t0, ok = time.time(), 0
    for sym in order[:per]:
        inf = info_for(sym)
        time.sleep(0.2)
        recs[sym]["anT"] = NOW.date().isoformat()
        if inf:
            ok += 1
            recs[sym]["an"] = inf["an"]
            if inf.get("kz"):
                recs[sym]["kz"] = inf["kz"]
            if inf.get("cur"):
                recs[sym]["cur"] = inf["cur"]
    log(f"Datenbank Analystendaten: {ok} von {min(per, len(order))} abgefragt ({time.time() - t0:.0f} s)")
    # Volatilitäts-Rang innerhalb der Datenbank
    vols = sorted(r["vol30"] for r in recs.values() if r.get("vol30") is not None)
    for r in recs.values():
        if r.get("vol30") is not None and len(vols) > 1:
            r["volRank"] = round(100 * sum(1 for x in vols if x < r["vol30"]) / (len(vols) - 1))
    # Zusammenhänge mit Watchlist und Datenbank
    try:
        t0 = time.time()
        cfg = bk.load_json(CONFIG) or {}
        core = [i["yq"] for i in cfg.get("items", []) if i.get("yq")] + [x["yq"] for x in cfg.get("quotes_extra", [])]
        weekly = bk.download(syms + core, period="3y", interval="1wk")
        core_ids = {i["yq"]: i["id"] for i in cfg.get("items", []) if i.get("yq")} | {x["yq"]: x["id"] for x in cfg.get("quotes_extra", [])}
        db_w = {s: weekly[s] for s in syms if s in weekly}
        core_w = {core_ids[s]: weekly[s] for s in core if s in weekly}
        links = corr_links([s for s in syms if s in db_w], db_w, core_w)
        for sym, l in links.items():
            if sym in recs:
                recs[sym]["links"] = l
        log(f"Datenbank Zusammenhänge: {len(links)} Titel ({time.time() - t0:.0f} s)")
    except Exception as e:
        log(f"Zusammenhänge fehlgeschlagen: {e}")
    parts = {k: {} for k in range(NCH)}
    for sym, r in recs.items():
        parts[chunk_of(sym)][sym] = r
    for k, items in parts.items():
        (CHUNKS / f"b{k}.json").write_text(json.dumps({"generated": NOW.isoformat(timespec="seconds"), "items": items},
                                                      ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"Datenbank-Basis: {len(recs)} Titel in {NCH} Teilen")


# ---------------------------------------------------------------- Kurse
def build_quotes():
    db = load_db()
    titles = db["titel"]
    prev = bk.load_json(LIST) or {}
    base = load_chunks()
    if not titles:
        LIST.write_text(json.dumps({"generated": NOW.isoformat(timespec="seconds"), "max": db["max"], "items": []}), encoding="utf-8")
        return
    syms = [t["id"] for t in titles]
    t0 = time.time()
    daily = bk.download(syms, period="7d", interval="1d")
    log(f"Datenbank Kurse: {len(daily)} von {len(syms)} ({time.time() - t0:.0f} s)")
    old = {i["i"]: i for i in prev.get("items", [])}
    if len(daily) < len(syms) * 0.3 and old:
        log("Yahoo liefert gerade kaum Kurse, die letzten Datenbank-Kurse bleiben.")
        return
    out = []
    for t in titles:
        sym = t["id"]
        b = base.get(sym, {})
        row = {"i": sym, "n": t["n"], "m": t["m"], "s": t.get("s"), "u": t.get("u"), "k": b.get("cur") or t.get("cur"),
               "city": t.get("city"), "seit": t.get("seit"), "dv": t.get("dv")}
        d = daily.get(sym)
        if d is not None and len(d):
            c = bk.to_utc_index(d)["Close"].astype(float).values
            row["p"] = bk.rnd(c[-1])
            if len(c) >= 2 and c[-2] > 0:
                row["pv"] = bk.rnd(c[-2])
                row["c"] = round((c[-1] / c[-2] - 1) * 100, 2)
            row["t"] = int(bk.to_utc_index(d).index[-1].timestamp())
        elif sym in old:
            for k in ("p", "pv", "c", "t"):
                if old[sym].get(k) is not None:
                    row[k] = old[sym][k]
            row["stale"] = True
        dd = b.get("daily") or {}
        sp = list((dd.get("c") or [])[-30:])
        if sp and row.get("p") is not None and row.get("t"):
            last_day = dd["d0"] + dd["t"][-1]
            sp = sp[:-1] + [row["p"]] if row["t"] // 86400 <= last_day else sp[1:] + [row["p"]]
        if len(sp) > 2:
            row["sp"] = sp
        if b.get("volRank") is not None:
            row["vr"] = b["volRank"]
        out.append(row)
    res = {"generated": NOW.isoformat(timespec="seconds"), "max": db["max"], "pro_lauf": db["pro_lauf"], "stand": db.get("stand"),
           "items": out}
    LIST.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"datenbank.json: {len(out)} Titel, {sum(1 for r in out if r.get('p') is not None)} mit Kurs, {LIST.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        if "--wachsen" in sys.argv:
            grow()
        elif "--basis" in sys.argv:
            build_basis()
        else:
            build_quotes()
    except Exception as e:  # die Website soll nie wegen der Datenbank ausfallen
        import traceback
        traceback.print_exc()
        log(f"Datenbank-Schritt fehlgeschlagen: {e}")
