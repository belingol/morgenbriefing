"""Kurzbeschreibungen für die Grossansicht: was eine Firma macht bzw. welche Strategie ein ETF verfolgt.

  python scripts/build_texte.py equities.bz2 etfs.bz2    einmalig bzw. wenn der Vorrat erneuert wird

Quelle: FinanceDatabase (MIT-Lizenz, https://github.com/JerBouma/FinanceDatabase), Spalte summary (Englisch),
gekürzt auf die ersten ein bis zwei Sätze. Aufgenommen werden alle Titel aus Watchlist, Universum (Vorrat der
Datenbank), config/etfs.json und dem SIX-Verzeichnis. Rohstoffe haben eigene deutsche Texte in config/rohstoffe.json.
Schreibt config/texte.json.
"""
import json
import re
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "config" / "texte.json"
MAX = 300


def short(txt):
    if not isinstance(txt, str):
        return None
    t = " ".join(txt.split())
    if len(t) < 30:
        return None
    # Sätze trennen, Abkürzungen wie Inc. oder Co. nicht als Satzende werten
    parts = re.split(r"(?<!\b[A-Z])(?<!\bInc)(?<!\bCo)(?<!\bLtd)(?<!\bCorp)(?<!\bNo)(?<!\bU\.S)(?<=[.!?])\s+(?=[A-Z])", t)
    out = ""
    for p in parts:
        if out and len(out) + 1 + len(p) > MAX:
            break
        out = (out + " " + p).strip()
    if len(out) > MAX + 80:
        out = out[:MAX].rsplit(" ", 1)[0] + " …"
    return out


def main(eq_path, etf_path):
    want = {}  # Kürzel in FinanceDatabase -> Schlüssel auf der Seite
    uni = json.loads((ROOT / "config" / "universum.json").read_text(encoding="utf-8"))
    for lst in uni["titel"].values():
        for t in lst:
            want[t["id"]] = t["id"]
    wl = json.loads((ROOT / "config" / "watchlist.json").read_text(encoding="utf-8"))
    for i in wl["items"]:
        if i.get("yq"):
            want[i["yq"]] = i["id"]
    cfg = json.loads((ROOT / "config" / "etfs.json").read_text(encoding="utf-8"))
    for g in cfg["gruppen"]:
        for c in g["kandidaten"]:
            want[c.get("yq") or c["id"]] = c["id"]
    vz = json.loads((ROOT / "config" / "etf_verzeichnis.json").read_text(encoding="utf-8"))
    for r in vz["items"]:
        want[r[0]] = r[0]
    items = {}
    for path in (eq_path, etf_path):
        d = pd.read_csv(path, compression="bz2", low_memory=False, usecols=["symbol", "summary"])
        d = d[d["symbol"].isin(want.keys())].drop_duplicates("symbol")
        for r in d.itertuples(index=False):
            s = short(r.summary)
            if s:
                items[want[r.symbol]] = s
    hint = ("Kurzbeschreibungen aus FinanceDatabase (MIT), Spalte summary, gekürzt. Schlüssel = Titel-Id auf der Seite. "
            "Neu bauen mit scripts/build_texte.py equities.bz2 etfs.bz2.")
    txt = '{\n "_hinweis": ' + json.dumps(hint, ensure_ascii=False) + ',\n "items": {\n'
    txt += ",\n".join(f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}" for k, v in sorted(items.items())) + "\n }\n}\n"
    OUT.write_text(txt, encoding="utf-8")
    print(f"texte.json: {len(items)} von {len(want)} Titeln, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
