"""ETF-Seite: die grössten ETFs der Welt, der Schweiz und Europas.

  python scripts/build_etf.py --basis   Fondsvermögen, Gebühren, Positionen, Branchen, Wertentwicklung und Jahresverlauf
                                        (morgens und mittags mit dem Briefing)
  python scripts/build_etf.py           aktuelle Kurse und Tagesverlauf (alle 15 Minuten)

Kandidaten und Schätzwerte stehen in config/etfs.json. Pro Gruppe kommen die grössten nach Fondsvermögen auf die Seite.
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


def build_basis():
    cfg = bk.load_json(CFG)
    prev = bk.load_json(OUT) or {}
    old = prev.get("items", {})
    cands = [dict(c, gruppe=g["id"]) for g in cfg["gruppen"] for c in g["kandidaten"]]
    for c in cands:
        c["yq"] = c["id"]
    frames = bk.download([c["yq"] for c in cands], period="5y", interval="1d")
    bk.fill_alternates(cands, frames, period="5y", interval="1d")
    log(f"ETF-Verlauf: {len(frames)} von {len(cands)}")
    if len(frames) < len(cands) * 0.4 and old:
        log("Zu wenige Kurse von Yahoo, die alte ETF-Seite bleibt.")
        return
    items = {}
    for c in cands:
        df = frames.get(c["yq"])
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
        it = {"id": c["id"], "yq": c["yq"], "name": c["name"], "short": c.get("short"), "index": c.get("index"), "art": c.get("art"),
              "gruppe": c["gruppe"], "cls": "etf", "aum": c.get("aum"), "aumSrc": "schaetzung", "ter": c.get("ter"), "terSrc": "schaetzung",
              "daily": {"d0": d0, "t": [int(ts.timestamp() // 86400) - d0 for ts in one.index], "c": [rnd(v) for v in one.values]},
              "perf": {"m1": perf(s, 30), "m3": perf(s, 91), "j1": perf(s, 365), "j3": perf(s, 3 * 365), "j5": perf(s, 5 * 365 - 10),
                       "ytd": round((s.iloc[-1] / ytd.iloc[-1] - 1) * 100, 1) if len(ytd) else None},
              "vol30": round(float(np.std(lr[-30:], ddof=1) * math.sqrt(252) * 100), 1) if len(lr) >= 20 else None,
              "trend": bk.trend(s.values)}
        t0 = time.time()
        det = fund_details(c["yq"])
        time.sleep(0.3)
        if det.get("aum"):
            it["aum"], it["aumSrc"] = det["aum"], "yahoo"
        if det.get("ter") is not None:
            it["ter"], it["terSrc"] = det["ter"], "yahoo"
        for k in ("cur", "yld", "hold", "sect"):
            if det.get(k) is not None:
                it[k] = det[k]
            elif old.get(c["id"], {}).get(k) is not None:
                it[k] = old[c["id"]][k]
        if old.get(c["id"], {}).get("q"):
            it["q"] = old[c["id"]]["q"]
        log(f"{c['id']}: {it['aum']} Mrd. USD ({it['aumSrc']}), Gebühr {it['ter']} %, {len(it.get('hold') or [])} Positionen ({time.time() - t0:.1f} s)")
        items[c["id"]] = it
    groups = []
    for g in cfg["gruppen"]:
        ids = [c["id"] for c in g["kandidaten"] if c["id"] in items]
        ids.sort(key=lambda i: -(items[i].get("aum") or 0))
        groups.append({"id": g["id"], "name": g["name"], "ids": ids[:g["anzahl"]]})
    keep = {i for g in groups for i in g["ids"]}
    res = {"generated": NOW.isoformat(timespec="seconds"), "basis": NOW.isoformat(timespec="seconds"), "gruppen": groups,
           "items": {k: v for k, v in items.items() if k in keep}}
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    summary = ', '.join(g['id'] + ' ' + str(len(g['ids'])) for g in groups)
    log(f"etf.json: {summary}, {OUT.stat().st_size // 1024} KB")


def build_quotes():
    res = bk.load_json(OUT)
    if not res or not res.get("items"):
        build_basis()
        res = bk.load_json(OUT)
        if not res or not res.get("items"):
            return
    items = res["items"]
    syms = [it["yq"] for it in items.values()]
    intraday = bk.download(syms, period="5d", interval="15m")
    daily = bk.download(syms, period="7d", interval="1d")
    log(f"ETF-Kurse: intraday {len(intraday)}, täglich {len(daily)} von {len(syms)}")
    if len(daily) < len(syms) * 0.3:
        log("Yahoo liefert gerade kaum ETF-Kurse, die letzten bleiben stehen.")
        return
    for it in items.values():
        q = {}
        d = daily.get(it["yq"])
        if d is not None and len(d):
            c = bk.to_utc_index(d)["Close"].astype(float).values
            q["p"] = rnd(c[-1])
            if len(c) >= 2 and c[-2] > 0:
                q["prev"] = rnd(c[-2])
                q["c"] = round((c[-1] / c[-2] - 1) * 100, 2)
        m = intraday.get(it["yq"])
        if m is not None and len(m):
            m = bk.to_utc_index(m)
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
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"ETF-Kurse geschrieben: {sum(1 for it in items.values() if (it.get('q') or {}).get('p') is not None)} von {len(items)}")


if __name__ == "__main__":
    try:
        build_basis() if "--basis" in sys.argv else build_quotes()
    except Exception as e:  # die übrige Seite soll nie wegen der ETFs ausfallen
        import traceback
        traceback.print_exc()
        log(f"ETF-Schritt fehlgeschlagen: {e}")
