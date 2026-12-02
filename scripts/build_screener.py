"""Screener: alle Aktien aus Watchlist und Datenbank mit Kennzahlen, Momentum und Branchen-Mittelwerten.

  python scripts/build_screener.py    liest kurse-basis.json, kurse.json, datenbank.json und db/b*.json,
                                      schreibt site/screener.json (ohne Netz, dauert Sekunden)
"""
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
OUT = SITE / "screener.json"
NOW = datetime.now(timezone.utc)
FX_USD = {"USD": 1, "CHF": 1.25, "EUR": 1.16, "GBP": 1.33, "GBp": 0.0133, "JPY": 0.0066, "HKD": 0.128, "CNY": 0.14,
          "KRW": 0.00071, "TWD": 0.031, "INR": 0.0114, "SGD": 0.77}
KZ = ("pe", "fpe", "pb", "ps", "dy", "pay", "rg", "eg", "gm", "om", "pm", "roe", "de", "beta")


def perf(daily, p, days):
    if not daily or not daily.get("t") or p is None:
        return None
    last = daily["d0"] + daily["t"][-1]
    for t, c in zip(reversed(daily["t"]), reversed(daily["c"])):
        if daily["d0"] + t <= last - days and c:
            return round((p / c - 1) * 100, 1)
    return None


def row(id_, name, region, sector, sub, cur, q, daily, trend, kz, watch):
    p = q.get("p")
    r = {"i": id_, "n": name, "m": region, "s": sector or "Sonstige", "u": sub or "Sonstige", "k": cur, "p": p, "c": q.get("c")}
    if watch:
        r["w"] = 1
    for key, days in (("m1", 30), ("m3", 91), ("m6", 182), ("j1", 365)):
        v = perf(daily, p, days)
        if v is not None:
            r[key] = v
    if trend:
        if trend.get("rsi") is not None:
            r["rsi"] = trend["rsi"]
        r["tr"] = trend.get("label")
        r["a200"] = 1 if trend.get("above200") else 0
    for k in KZ:
        if (kz or {}).get(k) is not None:
            r[k] = kz[k]
    if (kz or {}).get("mc"):
        r["mc"] = round(kz["mc"] * FX_USD.get(cur or "USD", 1), 2)
    return r


def main():
    basis = bk.load_json(SITE / "kurse-basis.json") or {}
    kurse = (bk.load_json(SITE / "kurse.json") or {}).get("items", {})
    rows = []
    for it in basis.get("items", []):
        if it.get("cls") != "stock":
            continue
        rows.append(row(it["id"], it["name"], it.get("region"), it.get("sector"), it.get("sub"), it.get("cur"), kurse.get(it["id"]) or {},
                        it.get("daily"), it.get("trend"), it.get("kz"), True))
    chunks = {}
    for k in range(32):
        d = bk.load_json(SITE / "db" / f"b{k}.json")
        if isinstance(d, dict):
            chunks.update(d.get("items", {}))
    for t in (bk.load_json(SITE / "datenbank.json") or {}).get("items", []):
        b = chunks.get(t["i"], {})
        rows.append(row(t["i"], t["n"], t.get("m"), t.get("s"), t.get("u"), t.get("k") or b.get("cur"),
                        {"p": t.get("p"), "c": t.get("c")}, b.get("daily"), b.get("trend"), b.get("kz"), False))
    med = {}
    for sec in sorted({r["s"] for r in rows}):
        rs = [r for r in rows if r["s"] == sec]
        m = {"n": len(rs)}
        for k in KZ + ("j1", "m3"):
            vals = [r[k] for r in rs if r.get(k) is not None]
            if len(vals) >= 5:
                m[k] = round(statistics.median(vals), 2)
        med[sec] = m
    out = {"generated": NOW.isoformat(timespec="seconds"), "rows": rows, "med": med}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_kz = sum(1 for r in rows if r.get("pe") is not None or r.get("dy") is not None)
    bk.log(f"screener.json: {len(rows)} Aktien, {with_kz} mit Kennzahlen, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        import traceback
        traceback.print_exc()
        bk.log(f"Screener fehlgeschlagen: {e}")
