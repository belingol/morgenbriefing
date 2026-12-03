"""ETF- und Rohstoff-Seite.

  python scripts/build_etf.py --basis   Fondsvermögen, Gebühren, Positionen, Branchen, Wertentwicklung und Jahresverlauf
                                        (morgens und mittags mit dem Briefing)
  python scripts/build_etf.py           aktuelle Kurse und Tagesverlauf (alle 15 Minuten)

Kandidaten und Schätzwerte stehen in config/etfs.json (-> site/etf.json) und config/rohstoffe.json (-> site/rohstoffe.json,
Terminkontrakte). Pro Gruppe kommen die grössten nach Fondsvermögen auf die Seite.
Datenquelle: Yahoo Finance über yfinance (ohne Key).
"""
import json
import math
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CFG = ROOT / "config" / "etfs.json"
OUT = ROOT / "site" / "etf.json"
CFG_ROH = ROOT / "config" / "rohstoffe.json"
OUT_ROH = ROOT / "site" / "rohstoffe.json"
# Fondsangaben (Währung, Gebühr, Positionen) pro Lauf nur für so viele ETFs neu holen, je ETF höchstens einmal pro Woche
INFO_MAX = 80
INFO_DAYS = 7
NOW = datetime.now(timezone.utc)
log, rnd = bk.log, bk.rnd
FX_USD = {"USD": 1, "CHF": 1.25, "EUR": 1.16, "GBP": 1.33, "GBp": 0.0133, "GBX": 0.0133}
SEKTOR = {"technology": "Technologie", "financial_services": "Finanzen", "healthcare": "Gesundheit",
          "consumer_cyclical": "Konsum zyklisch", "consumer_defensive": "Konsum Basis", "communication_services": "Kommunikation",
          "industrials": "Industrie", "energy": "Energie", "basic_materials": "Rohstoffe", "realestate": "Immobilien",
          "utilities": "Versorger"}


def fund_details(sym):
    """Fondsvermögen, Gebühr, Rendite, grösste Positionen und Branchen von Yahoo. Fehlt etwas, bleibt es leer."""
    import yfinance as yf
    out = {}
    t = yf.Ticker(sym)
    try:
        info = t.info or {}
    except Exception as e:
        log(f"{sym}: keine Fondsdaten ({e})")
        info = {}
    if not info.get("totalAssets"):
        log(f"{sym}: Yahoo liefert {len(info)} Fondsangaben, ohne Fondsvermögen")
    cur = info.get("currency")
    if cur:
        out["cur"] = cur
    ta = info.get("totalAssets")
    if isinstance(ta, (int, float)) and ta > 0:
        out["aum"] = round(ta * FX_USD.get(info.get("financialCurrency") or cur or "USD", 1) / 1e9, 1)
    ter = info.get("netExpenseRatio")
    if isinstance(ter, (int, float)) and 0 < ter < 2.5:
        out["ter"] = round(float(ter), 2)
    y = info.get("yield")
    if isinstance(y, (int, float)) and 0 < y < 0.2:
        out["yld"] = round(y * 100, 2)
    try:
        fd = t.funds_data
        th = fd.top_holdings
        if th is not None and len(th):
            col = "Holding Percent" if "Holding Percent" in th.columns else th.columns[-1]
            name = "Name" if "Name" in th.columns else None
            out["hold"] = [[str(r[name]) if name else str(idx), round(float(r[col]) * 100, 2)] for idx, r in th.head(10).iterrows()]
        sw = fd.sector_weightings or {}
        sect = sorted(((SEKTOR.get(k, k), float(v)) for k, v in sw.items() if isinstance(v, (int, float)) and v > 0), key=lambda x: -x[1])
        if sect:
            out["sect"] = [[k, round(v * 100, 1)] for k, v in sect]
    except Exception as e:  # nicht jeder Fonds hat diese Angaben
        log(f"{sym}: keine Positionen ({str(e)[:80]})")
    return out


def perf(s, days):
    cut = s.index[-1] - timedelta(days=days)
    past = s[s.index <= cut]
    if not len(past) or past.iloc[-1] <= 0:
        return None
    return round((s.iloc[-1] / past.iloc[-1] - 1) * 100, 1)


def scale(df, div):
    """Kurse in US-Cent (Agrar, Vieh) in US-Dollar umrechnen."""
    if not div or div == 1:
        return df
    out = df.copy()
    for col in ("Open", "High", "Low", "Close"):
        if col in out:
            out[col] = out[col] / div
    return out


def build_basis(roh=False):
    cfg_p, out_p = (CFG_ROH, OUT_ROH) if roh else (CFG, OUT)
    what = "Rohstoff" if roh else "ETF"
    cfg = bk.load_json(cfg_p)
    prev = bk.load_json(out_p) or {}
    old = prev.get("items", {})
    cands = [dict(c, gruppe=g["id"]) for g in cfg["gruppen"] for c in g["kandidaten"]]
    for c in cands:
        c["yq"] = c.get("yq") or c["id"]
    frames = bk.download([c["yq"] for c in cands], period="5y", interval="1d")
    bk.fill_alternates(cands, frames, period="5y", interval="1d")
    log(f"{what}-Verlauf: {len(frames)} von {len(cands)}")
    if len(frames) < len(cands) * 0.4 and old:
        log(f"Zu wenige Kurse von Yahoo, die alte {what}-Seite bleibt.")
        return
    items = {}
    n_info = 0
    for c in cands:
        df = frames.get(c["yq"])
        if df is not None:
            df = scale(df, c.get("div"))
        if df is None:
            if c["id"] in old:
                items[c["id"]] = dict(old[c["id"]], stale=True)
            else:
                log(f"{c['id']}: keine Kurse, nicht auf der Seite")
            continue
        s = bk.to_utc_index(df)["Close"].astype(float)
        s = s[s > 0]
        if len(s) < 30:
            continue
        one = s[s.index >= NOW - timedelta(days=372)]
        d0 = int(one.index[0].timestamp() // 86400)
        lr = np.diff(np.log(s.values))
        ytd = s[s.index < datetime(NOW.year, 1, 1, tzinfo=timezone.utc)]
        it = {"id": c["id"], "yq": c["yq"], "name": c["name"], "short": c.get("short"), "gruppe": c["gruppe"],
              "daily": {"d0": d0, "t": [int(ts.timestamp() // 86400) - d0 for ts in one.index], "c": [rnd(v) for v in one.values]},
              "perf": {"m1": perf(s, 30), "m3": perf(s, 91), "j1": perf(s, 365), "j3": perf(s, 3 * 365), "j5": perf(s, 5 * 365 - 10),
                       "ytd": round((s.iloc[-1] / ytd.iloc[-1] - 1) * 100, 1) if len(ytd) else None},
              "vol30": round(float(np.std(lr[-30:], ddof=1) * math.sqrt(252) * 100), 1) if len(lr) >= 20 else None,
              "trend": bk.trend(s.values)}
        o = old.get(c["id"], {})
        if o.get("q"):
            it["q"] = o["q"]
        if roh:
            it.update({"cls": "cmd", "kat": c["gruppe"], "einheit": c.get("einheit"), "boerse": c.get("boerse"), "cur": "USD"})
            if c.get("div"):
                it["div"] = c["div"]
            items[c["id"]] = it
            continue
        it.update({"index": c.get("index"), "art": c.get("art"), "kat": c.get("kat"), "isin": c.get("isin"), "cls": "etf",
                   "aum": c.get("aum"), "aumSrc": "schaetzung", "ter": c.get("ter"), "terSrc": "schaetzung", "cur": c.get("cur")})
        # Fondsangaben von Yahoo nur ab und zu neu holen (langsam, liefert oft nichts); sonst die letzten behalten
        t0 = time.time()
        fresh = o.get("chk") and (NOW - datetime.fromisoformat(o["chk"])).days < INFO_DAYS
        if not fresh and n_info < INFO_MAX:
            det = fund_details(c["yq"])
            det["chk"] = NOW.isoformat(timespec="seconds")
            n_info += 1
            time.sleep(0.3)
        else:
            det = {k: o[k] for k in ("aum", "ter", "cur", "yld", "hold", "sect", "chk") if o.get(k) is not None and (k not in ("aum", "ter") or o.get(k + "Src") == "yahoo")}
        if det.get("chk"):
            it["chk"] = det["chk"]
        if det.get("aum"):
            it["aum"], it["aumSrc"] = det["aum"], "yahoo"
        if det.get("ter") is not None:
            it["ter"], it["terSrc"] = det["ter"], "yahoo"
        for k in ("cur", "yld", "hold", "sect"):
            if det.get(k) is not None:
                it[k] = det[k]
            elif o.get(k) is not None:
                it[k] = o[k]
        if not it.get("cur"):
            it["cur"] = "GBp" if c["yq"].endswith(".L") else "CHF" if c["yq"].endswith(".SW") else "EUR" if "." in c["yq"] else "USD"
        if time.time() - t0 > 0.5:
            log(f"{c['id']}: {it['aum']} Mrd. USD ({it['aumSrc']}), Gebühr {it['ter']} %, {it['cur']}, {len(it.get('hold') or [])} Positionen ({time.time() - t0:.1f} s)")
        items[c["id"]] = it
    if not roh:
        log(f"Fondsangaben neu geholt: {n_info}")
    groups = []
    for g in cfg["gruppen"]:
        ids = [c["id"] for c in g["kandidaten"] if c["id"] in items]
        ids.sort(key=lambda i: -(items[i].get("aum") or 0))
        if not roh:
            ids.sort(key=lambda i: -(items[i].get("aum") or 0))
        groups.append({"id": g["id"], "name": g["name"], "ids": ids[:g.get("anzahl", len(ids))]})
    keep = {i for g in groups for i in g["ids"]}
    res = {"generated": NOW.isoformat(timespec="seconds"), "basis": NOW.isoformat(timespec="seconds"), "gruppen": groups,
           "items": {k: v for k, v in items.items() if k in keep}}
    out_p.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    summary = ', '.join(g['id'] + ' ' + str(len(g['ids'])) for g in groups)
    log(f"{out_p.name}: {summary}, {out_p.stat().st_size // 1024} KB")


def build_quotes(roh=False):
    out_p = OUT_ROH if roh else OUT
    what = "Rohstoff" if roh else "ETF"
    res = bk.load_json(out_p)
    if not res or not res.get("items"):
        build_basis(roh)
        res = bk.load_json(out_p)
        if not res or not res.get("items"):
            return
    items = res["items"]
    syms = [it["yq"] for it in items.values()]
    intraday = bk.download(syms, period="5d", interval="15m")
    daily = bk.download(syms, period="7d", interval="1d")
    log(f"{what}-Kurse: intraday {len(intraday)}, täglich {len(daily)} von {len(syms)}")
    if len(daily) < len(syms) * 0.3:
        log(f"Yahoo liefert gerade kaum {what}-Kurse, die letzten bleiben stehen.")
        return
    for it in items.values():
        q = {}
        d = daily.get(it["yq"])
        if d is not None:
            d = scale(d, it.get("div"))
        if d is not None and len(d):
            c = bk.to_utc_index(d)["Close"].astype(float).values
            q["p"] = rnd(c[-1])
            if len(c) >= 2 and c[-2] > 0:
                q["prev"] = rnd(c[-2])
                q["c"] = round((c[-1] / c[-2] - 1) * 100, 2)
        m = intraday.get(it["yq"])
        if m is not None and len(m):
            m = bk.to_utc_index(scale(m, it.get("div")))
            ts = np.array([int(x.timestamp()) for x in m.index])
            cl = m["Close"].astype(float).values
            q["t"] = int(ts[-1])
            sp = cl[ts >= ts[-1] - 18 * 3600]
            if len(sp) > 40:
                sp = sp[np.linspace(0, len(sp) - 1, 40).round().astype(int)]
            q["spark"] = [rnd(v) for v in sp]
            t0 = int(ts[0] // 60)
            q["i"] = {"t0": t0, "t": [int(x // 60) - t0 for x in ts], "c": [rnd(v) for v in cl]}
            q["p"] = rnd(cl[-1])
            if q.get("prev"):
                q["c"] = round((cl[-1] / q["prev"] - 1) * 100, 2)
        if q:
            it["q"] = q
        elif it.get("q"):
            it["q"]["stale"] = True
    res["generated"] = NOW.isoformat(timespec="seconds")
    out_p.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"{what}-Kurse geschrieben: {sum(1 for it in items.values() if (it.get('q') or {}).get('p') is not None)} von {len(items)}")


if __name__ == "__main__":
    for roh in (False, True):
        try:
            build_basis(roh) if "--basis" in sys.argv else build_quotes(roh)
        except Exception as e:  # die übrige Seite soll nie wegen der ETFs oder Rohstoffe ausfallen
            import traceback
            traceback.print_exc()
            log(f"{'Rohstoff' if roh else 'ETF'}-Schritt fehlgeschlagen: {e}")
