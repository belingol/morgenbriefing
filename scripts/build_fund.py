"""Fundamentaldaten: Umsatz, Gewinn und Bilanz der letzten Jahre und Quartale je Aktie.

  python scripts/build_fund.py    holt reihum die Titel mit den ältesten Daten (Watchlist zuerst, dann Datenbank)
                                  und schreibt site/fundamental.json

Pro Lauf FUND_MAX Titel (Standard 300), weil Yahoo pro Titel drei Abrufe braucht. Werte in Millionen der Berichtswährung.
Datenquelle: Yahoo Finance über yfinance (ohne Key).
"""
import json
import math
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "fundamental.json"
BASIS = ROOT / "site" / "kurse-basis.json"
DBCFG = ROOT / "config" / "datenbank.json"
NOW = datetime.now(timezone.utc)
log = bk.log
INC = {"rev": ["Total Revenue", "Operating Revenue"], "ni": ["Net Income", "Net Income Common Stockholders"],
       "op": ["Operating Income", "EBIT"], "gp": ["Gross Profit"], "eps": ["Diluted EPS", "Basic EPS"]}
BAL = {"ta": ["Total Assets"], "td": ["Total Debt"], "cash": ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"],
       "eq": ["Stockholders Equity", "Common Stock Equity"]}


def pick(df, names, col, mio=True):
    for n in names:
        if n in df.index:
            v = df.at[n, col]
            try:
                v = float(v)
            except (TypeError, ValueError):
                continue
            if math.isfinite(v):
                return round(v / 1e6, 1) if mio else round(v, 2)
    return None


def fetch(yq):
    import yfinance as yf
    t = yf.Ticker(yq)
    rec = {"t": NOW.date().isoformat()}
    try:
        inc = t.income_stmt
        if inc is not None and not inc.empty:
            cols = sorted(inc.columns)[-5:]
            rec["y"] = [[c.year] + [pick(inc, INC[k], c, k != "eps") for k in ("rev", "ni", "op", "gp", "eps")] for c in cols]
            rec["y"] = [r for r in rec["y"] if any(v is not None for v in r[1:3])]
    except Exception as e:
        log(f"{yq}: Jahreszahlen fehlen ({str(e)[:80]})")
    time.sleep(0.3)
    try:
        q = t.quarterly_income_stmt
        if q is not None and not q.empty:
            cols = sorted(q.columns)[-6:]
            rec["q"] = [[c.strftime("%Y-%m")] + [pick(q, INC[k], c) for k in ("rev", "ni")] for c in cols]
            rec["q"] = [r for r in rec["q"] if any(v is not None for v in r[1:])]
    except Exception as e:
        log(f"{yq}: Quartalszahlen fehlen ({str(e)[:80]})")
    time.sleep(0.3)
    try:
        b = t.balance_sheet
        if b is not None and not b.empty:
            c = sorted(b.columns)[-1]
            bs = {k: pick(b, v, c) for k, v in BAL.items()}
            if any(v is not None for v in bs.values()):
                rec["bs"] = dict(bs, y=c.year)
    except Exception as e:
        log(f"{yq}: Bilanz fehlt ({str(e)[:80]})")
    return rec if any(k in rec for k in ("y", "q", "bs")) else None


def main():
    prev = bk.load_json(OUT) or {}
    items = prev.get("items", {})
    basis = bk.load_json(BASIS) or {}
    titles = [(i["id"], i["yq"], 0) for i in basis.get("items", []) if i.get("cls") == "stock" and i.get("yq")]
    titles += [(t["id"], t["id"], 1) for t in (bk.load_json(DBCFG) or {}).get("titel", [])]
    if not titles:
        log("Keine Titel für Fundamentaldaten.")
        return
    per = int(os.environ.get("FUND_MAX") or 300)
    # zuerst, was noch fehlt (Watchlist vor Datenbank), dann die ältesten
    order = sorted(titles, key=lambda x: (x[0] in items, (items.get(x[0]) or {}).get("t", ""), x[2]))
    t0, ok, tried = time.time(), 0, 0
    for tid, yq, _ in order[:per]:
        tried += 1
        try:
            rec = fetch(yq)
        except Exception as e:
            log(f"{yq}: {e}")
            rec = None
        if rec:
            items[tid] = rec
            ok += 1
        elif tid in items:
            items[tid]["t"] = NOW.date().isoformat()  # nicht sofort wieder versuchen
        else:
            items[tid] = {"t": NOW.date().isoformat()}
        if time.time() - t0 > 600:
            log("Zeitlimit erreicht, der Rest folgt im nächsten Lauf.")
            break
    known = {t[0] for t in titles}
    items = {k: v for k, v in items.items() if k in known}
    OUT.write_text(json.dumps({"generated": NOW.isoformat(timespec="seconds"), "items": items}, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8")
    have = sum(1 for v in items.values() if len(v) > 1)
    log(f"Fundamentaldaten: {ok} von {tried} geholt ({time.time() - t0:.0f} s), insgesamt {have} von {len(titles)} Titeln, "
        f"{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        import traceback
        traceback.print_exc()
        log(f"Fundamentaldaten fehlgeschlagen: {e}")
