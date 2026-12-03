"""Verzeichnis aller ETFs und ETCs an der SIX, damit man im Portfolio jeden davon findet (auch per ISIN beim CSV-Import).

  python scripts/build_etf_liste.py --verzeichnis etfs.bz2   einmalig: config/etf_verzeichnis.json aus FinanceDatabase bauen
  python scripts/build_etf_liste.py                         Kurse holen -> site/etf-liste.json und Verlauf -> site/etfl/b0..b15.json

Quelle der Liste: FinanceDatabase (MIT-Lizenz, https://github.com/JerBouma/FinanceDatabase), Datei database/etfs.bz2,
alle nicht gelöschten Einträge der Börse EBS (SIX Swiss Exchange). ETFs aus config/etfs.json (mit eigener Detailseite)
fehlen hier, die stehen in site/etf.json.
Kurse: Yahoo Finance über yfinance, Tageskurse der letzten zwei Jahre. Der Verlauf (1 Jahr), Wertentwicklung, Schwankung und
Trend landen pro Titel in site/etfl/b<k>.json (16 Teile, k = Hash des Kürzels wie in etfs.js), damit die Seite für jeden
SIX-ETF eine Grossansicht mit Chart zeigen kann, ohne alles auf einmal zu laden.
"""
import json
import math
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
VZ = ROOT / "config" / "etf_verzeichnis.json"
CFG = ROOT / "config" / "etfs.json"
OUT = ROOT / "site" / "etf-liste.json"
HIST = ROOT / "site" / "etfl"
NCH = 16
NOW = datetime.now(timezone.utc)
# Yahoo braucht für 60 Kürzel rund 15 s. Pro Lauf höchstens so lange holen, beim nächsten Lauf geht es dort weiter.
BUDGET_S = 7 * 60
CHUNK = 60
# So oft hintereinander ohne Kurs, dann wird ein Kürzel nicht mehr abgefragt
DEAD_AFTER = 3
log, rnd = bk.log, bk.rnd

KAT = {"Equities": "aktien", "Fixed Income": "anleihen", "Commodities": "rohstoffe", "Real Estate": "immobilien", "Cash": "geldmarkt",
       "Derivatives": "hebel", "Currencies": "waehrungen", "Alternatives": "alternativ"}


def build_verzeichnis(src):
    import pandas as pd
    d = pd.read_csv(src, compression="bz2" if str(src).endswith("bz2") else None, low_memory=False)
    d = d[(d["exchange"] == "EBS") & (d["delisted"] != True)].drop_duplicates("symbol")  # noqa: E712
    rows = []
    for r in d.itertuples(index=False):
        if not isinstance(r.symbol, str) or not r.symbol.endswith(".SW"):
            continue
        name = " ".join(str(r.name).split()) if isinstance(r.name, str) else r.symbol
        cg = r.category_group if isinstance(r.category_group, str) else ""
        kat = KAT.get(cg, "aktien" if cg else "")
        rows.append([r.symbol, name[:90], r.currency if isinstance(r.currency, str) else "", r.isin if isinstance(r.isin, str) else "", kat])
    rows.sort()
    txt = '{\n "_hinweis": "Alle ETFs und ETCs an der SIX aus FinanceDatabase (MIT). Spalten: Yahoo-Kürzel, Name, Handelswährung, ISIN, Art (aktien, anleihen, rohstoffe, immobilien, geldmarkt, hebel, waehrungen, alternativ). Neu bauen mit scripts/build_etf_liste.py --verzeichnis etfs.bz2.",\n "items": [\n'
    txt += ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in rows) + "\n ]\n}\n"
    VZ.write_text(txt, encoding="utf-8")
    log(f"etf_verzeichnis.json: {len(rows)} Einträge")


def chunk_of(sym):
    h = 0
    for ch in sym:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % NCH


def perf(s, days):
    cut = s.index[-1] - timedelta(days=days)
    past = s[s.index <= cut]
    if not len(past) or past.iloc[-1] <= 0 or (cut - past.index[-1]).days > 10:
        return None
    return round((s.iloc[-1] / past.iloc[-1] - 1) * 100, 1)


def history(df):
    """Verlauf, Wertentwicklung, Schwankung und Trend für die Grossansicht."""
    import numpy as np
    s = bk.to_utc_index(df)["Close"].astype(float)
    s = s[s > 0]
    if len(s) < 5:
        return None
    one = s[s.index >= NOW - timedelta(days=372)]
    d0 = int(one.index[0].timestamp() // 86400)
    lr = np.diff(np.log(s.values))
    ytd = s[s.index < datetime(NOW.year, 1, 1, tzinfo=timezone.utc)]
    return {"daily": {"d0": d0, "t": [int(ts.timestamp() // 86400) - d0 for ts in one.index], "c": [rnd(v) for v in one.values]},
            "perf": {"m1": perf(s, 30), "m3": perf(s, 91), "m6": perf(s, 182), "j1": perf(s, 365),
                     "ytd": round((s.iloc[-1] / ytd.iloc[-1] - 1) * 100, 1) if len(ytd) else None},
            "vol30": round(float(np.std(lr[-30:], ddof=1) * math.sqrt(252) * 100), 1) if len(lr) >= 20 else None,
            "trend": bk.trend(s.values), "hi": rnd(float(one.max())), "lo": rnd(float(one.min())), "t": int(s.index[-1].timestamp())}


def build_quotes():
    vz = bk.load_json(VZ) or {}
    cfg = bk.load_json(CFG) or {"gruppen": []}
    skip = {c["id"] for g in cfg["gruppen"] for c in g["kandidaten"]}
    rows = [r for r in vz.get("items", []) if r[0] not in skip]
    old = bk.load_json(OUT) or {}
    prev = {x["i"]: x for x in old.get("items", [])}
    miss = {k: v for k, v in (old.get("miss") or {}).items()}
    syms = [r[0] for r in rows if miss.get(r[0], 0) < DEAD_AFTER]
    # Reihum: dort anfangen, wo der letzte Lauf aufgehört hat
    start = old.get("next", 0) if 0 <= old.get("next", 0) < len(syms) else 0
    order = syms[start:] + syms[:start]
    daily, done, t0 = {}, 0, time.time()
    while done < len(order) and time.time() - t0 < BUDGET_S:
        chunk = order[done:done + CHUNK]
        # ohne zweiten Durchgang: ein Teil der Kürzel ist bei Yahoo leer, das Nachladen ohne Threads würde zu lange dauern
        daily.update(bk.download(chunk, retry=False, period="2y", interval="1d"))
        done += len(chunk)
    asked = set(order[:done])
    log(f"SIX-ETFs: {done} von {len(order)} abgefragt in {time.time() - t0:.0f} s, Kurse für {len(daily)}")
    if done and len(daily) < done * 0.2 and prev:
        log("Yahoo liefert gerade kaum Kurse, die alte Liste bleibt.")
        return
    for s in asked:
        if s in daily:
            miss.pop(s, None)
        else:
            miss[s] = miss.get(s, 0) + 1
    # Verlauf: alte Teile übernehmen, neu geholte Titel ersetzen
    HIST.mkdir(parents=True, exist_ok=True)
    parts = {k: ((bk.load_json(HIST / f"b{k}.json") or {}).get("items") or {}) for k in range(NCH)}
    hist = {}
    for sym, df in daily.items():
        try:
            h = history(df)
        except Exception as e:  # ein kaputter Verlauf soll die Liste nicht aufhalten
            log(f"{sym}: kein Verlauf ({str(e)[:60]})")
            h = None
        if h:
            hist[sym] = h
            parts[chunk_of(sym)][sym] = h
    out = []
    for sym, name, cur, isin, kat in rows:
        x = {"i": sym, "n": name, "k": cur or "CHF"}
        if isin:
            x["isin"] = isin
        if kat:
            x["kat"] = kat
        df = daily.get(sym)
        if df is not None and len(df):
            df = bk.to_utc_index(df)
            c = df["Close"].astype(float).values
            if c[-1] > 0:
                x["p"] = rnd(c[-1])
                x["t"] = int(df.index[-1].timestamp())
                if len(c) >= 2 and c[-2] > 0:
                    x["pv"] = rnd(c[-2])
                    x["c"] = round((c[-1] / c[-2] - 1) * 100, 2)
        elif sym in prev and prev[sym].get("p") is not None:
            for k in ("p", "pv", "c", "t"):
                if prev[sym].get(k) is not None:
                    x[k] = prev[sym][k]
            if sym in asked:
                x["alt"] = 1
        if x.get("p") is None:
            continue
        h = hist.get(sym) or parts[chunk_of(sym)].get(sym)
        if h:
            if (h.get("perf") or {}).get("j1") is not None:
                x["j1"] = h["perf"]["j1"]
            c = h["daily"]["c"]
            if len(c) >= 2:
                x["sp"] = c[-15:]  # Mini-Graph: rund drei Wochen
        out.append(x)
    keep = {x["i"] for x in out}
    n_hist = 0
    for k in range(NCH):
        items = {s: v for s, v in parts[k].items() if s in keep}
        n_hist += len(items)
        (HIST / f"b{k}.json").write_text(json.dumps({"items": items}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"Verlauf für {n_hist} SIX-ETFs, {sum((HIST / f'b{k}.json').stat().st_size for k in range(NCH)) // 1024} KB in {NCH} Teilen")
    nxt = (start + done) % len(syms) if syms else 0
    res = {"generated": NOW.isoformat(timespec="seconds"), "boerse": "SIX", "next": nxt, "miss": miss, "items": out}
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"etf-liste.json: {len(out)} ETFs mit Kurs, {sum(1 for v in miss.values() if v >= DEAD_AFTER)} ohne Kurse ausgelassen, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        if "--verzeichnis" in sys.argv:
            build_verzeichnis(sys.argv[sys.argv.index("--verzeichnis") + 1])
        else:
            build_quotes()
    except Exception as e:  # die übrige Seite soll nie wegen der Liste ausfallen
        import traceback
        traceback.print_exc()
        log(f"SIX-ETF-Liste fehlgeschlagen: {e}")
