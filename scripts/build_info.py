"""Kurzbeschreibung und wichtigste Schlagzeilen pro Titel für die Grossansicht.

  python scripts/build_info.py    schreibt site/info/b0.json … b15.json (Teil k = Hash der Titel-Id, wie in common.js)

Texte: config/texte_de.json (deutsch, von Hand: Rohstoffe, Krypto, Devisen) und config/texte.json (englisch, aus
FinanceDatabase: Aktien und ETFs). Schlagzeilen: Yahoo Finance über yfinance (ohne Key), reihum für Watchlist,
Datenbank, ausgewählte ETFs und Rohstoffe, die ältesten zuerst. Pro Lauf höchstens INFO_BUDGET Sekunden (Standard 300).
Pro Titel bleiben die 5 wichtigsten Meldungen der letzten 14 Tage: Zahlen, Prognosen, Analysten, Übernahmen,
Klagen und Zulassungen zählen mehr als allgemeine Börsenberichte, neuere mehr als ältere.
"""
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_kurse as bk  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
OUT = SITE / "info"
NCH = 16
NOW = datetime.now(timezone.utc)
BUDGET_S = int(os.environ.get("INFO_BUDGET") or 300)
KEEP_DAYS = 14
log = bk.log

# Gewicht je Stichwort: was den Kurs typischerweise bewegt
KEYS = [
    (r"\b(earnings|results|quarter(ly)?|q[1-4]|revenue|profit|eps|sales)\b", 3),
    (r"\b(guidance|outlook|forecast|raises|cuts|warns?|warning)\b", 3),
    (r"\b(upgrade[sd]?|downgrade[sd]?|price target|rating|initiat\w+ coverage|overweight|underweight|outperform)\b", 2.5),
    (r"\b(acquir\w+|acquisition|merger|takeover|buyout|deal|stake|bid)\b", 2.5),
    (r"\b(lawsuit|sues?|probe|investigation|antitrust|fine[sd]?|recall|sec\b|doj\b)\b", 2),
    (r"\b(fda|approval|approved|trial|phase [1-3i]+)\b", 2),
    (r"\b(ceo|cfo|resigns?|steps down|appoint\w*)\b", 2),
    (r"\b(dividend|buyback|repurchase|split|ipo|offering)\b", 1.5),
    (r"\b(tariffs?|sanctions?|ban|export controls?|opec\+?|fed|rate cut|inflation)\b", 1.5),
    (r"\b(surge[sd]?|soar\w*|plunge[sd]?|tumble[sd]?|jump\w*|slump\w*|rall(y|ies))\b", 1),
]
NOISE = re.compile(r"(stocks? to (buy|watch)|should you|is it time|top \d+|\d+ (best|top)|vs\.? |better buy|motley|zacks rank|\?$|"
                   r"what to expect|here'?s why|morning brief|market wrap|live updates)", re.I)


def chunk_of(sym):
    h = 0
    for ch in sym:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % NCH


def score(title, ts):
    t = title.lower()
    s = sum(w for rx, w in KEYS if re.search(rx, t))
    if NOISE.search(title):
        s -= 3
    age = max(0.0, (NOW.timestamp() - ts) / 86400)
    return s + max(0.0, 4 - age * 0.5)  # frische Meldungen zuerst, nach 8 Tagen kein Bonus mehr


def parse(n):
    """yfinance liefert je nach Endpunkt zwei Formate."""
    c = n.get("content") if isinstance(n.get("content"), dict) else None
    if c:
        if c.get("contentType") not in (None, "STORY", "ARTICLE"):
            return None
        title = c.get("title")
        url = ((c.get("clickThroughUrl") or {}).get("url") or (c.get("canonicalUrl") or {}).get("url"))
        src = (c.get("provider") or {}).get("displayName")
        try:
            ts = int(datetime.fromisoformat(str(c.get("pubDate")).replace("Z", "+00:00")).timestamp())
        except ValueError:
            return None
    else:
        title, url, src, ts = n.get("title"), n.get("link"), n.get("publisher"), n.get("providerPublishTime")
    if not title or not ts or not url or not str(url).startswith("http"):
        return None
    return [int(ts), " ".join(str(title).split())[:220], url, (src or "")[:40]]


def news(yq):
    import yfinance as yf
    # Suche statt Ticker.get_news: die Suche braucht kein Crumb und lief aus GitHub Actions zuverlässig
    try:
        raw = yf.Search(yq, max_results=1, news_count=12, lists_count=0, include_cb=False, recommended=0, timeout=15).news or []
    except Exception as e:  # Netz oder Rate-Limit
        return None, str(e)[:120]
    # Meldungen mit Kürzel-Angabe nur nehmen, wenn sie diesen Titel betreffen
    if any(n.get("relatedTickers") for n in raw):
        raw = [n for n in raw if not n.get("relatedTickers") or yq in n["relatedTickers"]]
    out, seen = [], set()
    for n in raw:
        p = parse(n)
        if not p or NOW.timestamp() - p[0] > KEEP_DAYS * 86400 or NOISE.search(p[1]):
            continue
        k = re.sub(r"\W+", "", p[1].lower())[:60]
        if k in seen:
            continue
        seen.add(k)
        out.append(p)
    out.sort(key=lambda p: -score(p[1], p[0]))
    return out[:5], None


def targets():
    """(Id auf der Seite, Yahoo-Kürzel), Watchlist zuerst."""
    out, seen = [], set()

    def add(i, yq):
        if i and yq and i not in seen:
            seen.add(i)
            out.append((i, yq))
    for it in (bk.load_json(SITE / "kurse-basis.json") or {}).get("items", []):
        if it.get("cls") in ("stock", "cmd", "crypto"):
            add(it["id"], it.get("yq"))
    for f in ("rohstoffe.json", "etf.json"):
        for it in ((bk.load_json(SITE / f) or {}).get("items") or {}).values():
            add(it["id"], it.get("yq") or it["id"])
    for r in (bk.load_json(SITE / "datenbank.json") or {}).get("items", []):
        add(r["i"], r["i"])
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    parts = {k: ((bk.load_json(OUT / f"b{k}.json") or {}).get("items") or {}) for k in range(NCH)}
    old = {i: v for p in parts.values() for i, v in p.items()}
    de = (bk.load_json(ROOT / "config" / "texte_de.json") or {}).get("items", {})
    en = (bk.load_json(ROOT / "config" / "texte.json") or {}).get("items", {})
    tg = targets()
    # Reihum: noch nie geholte zuerst (in Reihenfolge Watchlist, ETFs, Datenbank), dann die ältesten
    order = sorted(range(len(tg)), key=lambda k: ((old.get(tg[k][0]) or {}).get("nt") or "", k))
    t0, done, got, errs = time.time(), 0, 0, 0
    fresh = {}
    with ThreadPoolExecutor(max_workers=6) as ex:
        k = 0
        while k < len(order) and time.time() - t0 < BUDGET_S:
            batch = [tg[j] for j in order[k:k + 30]]
            k += len(batch)
            futs = {ex.submit(news, yq): i for i, yq in batch}
            for f in as_completed(futs):
                lst, err = f.result()
                done += 1
                if err is not None:
                    errs += 1
                    if errs <= 3:
                        log(f"Yahoo-News {futs[f]}: {err}")
                    continue
                fresh[futs[f]] = lst
                got += bool(lst)
            if done >= 60 and errs > done * 0.6:
                log(f"Yahoo-News: zu viele Fehler ({errs} von {done}), abgebrochen")
                break
            time.sleep(0.5)
    log(f"Schlagzeilen: {done} von {len(tg)} Titeln abgefragt in {time.time() - t0:.0f} s, {got} mit Meldungen, {errs} Fehler")
    stamp = NOW.isoformat(timespec="seconds")
    six = {x["i"] for x in (bk.load_json(SITE / "etf-liste.json") or {}).get("items", [])}
    ids = {i for i, _ in tg} | set(de) | six
    new = {k: {} for k in range(NCH)}
    n_txt = 0
    for i in ids:
        rec = {}
        if i in de:
            rec["d"], rec["de"] = de[i], 1
        elif i in en:
            rec["d"] = en[i]
        o = old.get(i) or {}
        if i in fresh:
            rec["n"], rec["nt"] = fresh[i], stamp
        elif o.get("nt"):
            # alte Meldungen behalten, aber nur die der letzten 14 Tage
            rec["n"] = [n for n in o.get("n") or [] if NOW.timestamp() - n[0] <= KEEP_DAYS * 86400]
            rec["nt"] = o["nt"]
        if not rec:
            continue
        n_txt += "d" in rec
        new[chunk_of(i)][i] = rec
    size = 0
    for k in range(NCH):
        p = OUT / f"b{k}.json"
        p.write_text(json.dumps({"generated": stamp, "items": new[k]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        size += p.stat().st_size
    log(f"info/: {sum(len(v) for v in new.values())} Titel, {n_txt} mit Beschreibung, {size // 1024} KB in {NCH} Teilen")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # die übrige Seite soll nie wegen der Zusatzinfos ausfallen
        import traceback
        traceback.print_exc()
        log(f"Infos pro Titel fehlgeschlagen: {e}")
