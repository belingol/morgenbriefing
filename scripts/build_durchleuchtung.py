"""ETF-Durchleuchtung: Bestandslisten der wichtigsten Indizes für das Portfolio.

  python scripts/build_durchleuchtung.py

Für jeden Korb in config/durchleuchtung.json holt das Skript die vollständige Bestandsliste eines Referenz-ETFs
(iShares-CSV von ishares.com oder Invesco), gratis und ohne Key, höchstens einmal pro Woche pro Korb.
Ergebnis: site/durchleuchtung.json. Scheitert ein Abruf, bleibt die letzte Liste; gibt es keine, gelten die
geschätzten Startwerte aus der Konfiguration.
"""
import csv
import io
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CFG = ROOT / "config" / "durchleuchtung.json"
OUT = ROOT / "site" / "durchleuchtung.json"
NOW = datetime.now(timezone.utc)
MAX_AGE = timedelta(days=6)
KEEP = 80  # so viele Titel pro Korb kommen auf die Seite, der Rest zählt als «übrige»
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept": "text/csv,application/json,text/html,*/*"}
ISHARES_AJAX = "1467271812596.ajax?fileType=csv&fileName={t}_holdings&dataType=fund"
SCREENER = ("https://www.ishares.com/us/product-screener/product-screener-v3.1.jsn?dcrPath=/templatedata/config/product-screener-v3/"
            "data/en/us-ishares/ishares-product-screener-backend-config&siteEntryPassthrough=true")
# Rückfall, falls die Produktliste von iShares nicht lädt (Produktnummer auf ishares.com/us)
ISHARES_ID = {"IVV": 239726, "URTH": 239696, "ACWI": 239600, "IEMG": 244050, "EWL": 239684, "EWG": 239650, "EWJ": 239665,
              "IEUR": 264617, "ITOT": 239724, "IWM": 239710, "IWF": 239706, "SOXX": 239705, "IYW": 239522}


def log(msg):
    print(msg, flush=True)


def get(url, timeout=40):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    for enc in ("utf-8-sig", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", "replace")


def fnum(s):
    s = str(s or "").strip().replace("%", "").replace(" ", "")
    if not s or s in ("-", "--"):
        return None
    s = s.replace(",", "")  # US-Format: Komma trennt Tausender
    try:
        return float(s)
    except ValueError:
        return None


def ishares_pages():
    """Ticker -> Produktseite aus der Produktliste von iShares (USA)."""
    try:
        data = json.loads(get(SCREENER, 60))
    except Exception as e:
        log(f"iShares-Produktliste nicht geladen ({str(e)[:120]})")
        return {}
    out = {}

    def walk(o):
        if isinstance(o, dict):
            t = o.get("localExchangeTicker") or o.get("ticker")
            u = o.get("productPageUrl")
            if isinstance(t, dict):
                t = t.get("r") or t.get("d")
            if isinstance(u, dict):
                u = u.get("r") or u.get("d")
            if isinstance(t, str) and isinstance(u, str) and u.startswith("/"):
                out.setdefault(t.upper(), u)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(data)
    log(f"iShares-Produktliste: {len(out)} ETFs")
    return out


def parse_rows(text):
    """Bestandsliste als CSV: Kopfzeile suchen, nur Aktien behalten."""
    lines = text.splitlines()
    start = next((i for i, l in enumerate(lines[:40]) if re.match(r'^﻿?"?(Ticker|Holding Ticker|Fund Ticker)"?,', l)), None)
    if start is None:
        return []
    rd = csv.DictReader(io.StringIO("\n".join(lines[start:])))
    rows = []
    for r in rd:
        r = {(k or "").strip(): (v or "").strip() for k, v in r.items() if k}
        cls = r.get("Asset Class") or r.get("Class of Shares") or "Equity"
        if cls and not re.search(r"equity|common|stock|aktie", cls, re.I):
            continue
        w = fnum(r.get("Weight (%)") or r.get("Weight") or r.get("Weight %"))
        name = r.get("Name") or r.get("Security Name") or ""
        tick = r.get("Ticker") or r.get("Holding Ticker") or ""
        if not w or w <= 0 or not name or name.lower() in ("cash", "usd cash"):
            continue
        rows.append([name.strip()[:60], tick.strip()[:14], round(w, 3), (r.get("Sector") or "").strip()[:30], (r.get("Location") or "").strip()[:24]])
    return rows


def as_of(text):
    m = re.search(r"as of,?\"?\s*\"?([A-Za-z]{3}\s+\d{1,2},\s*\d{4})", text[:2000])
    if m:
        try:
            return datetime.strptime(m.group(1).replace(",", ", ").replace("  ", " "), "%b %d, %Y").date().isoformat()
        except ValueError:
            pass
    return NOW.date().isoformat()


def csv_link(html, t):
    """Auf der Produktseite steht der echte Download-Link der Bestandsliste (…/1234567890.ajax?fileType=csv…)."""
    links = re.findall(r'href="([^"]+?\.ajax\?fileType=csv[^"]*)"', html)
    links = [l.replace("&amp;", "&") for l in links]
    links.sort(key=lambda l: (t.lower() + "_holdings" not in l.lower(), "dataType=fund" not in l))
    return links[0] if links else None


def fetch_ishares(t, pages):
    urls = []
    if pages.get(t):
        urls.append("https://www.ishares.com" + pages[t].rstrip("/") + "/" + ISHARES_AJAX.format(t=t))
    if ISHARES_ID.get(t):
        urls.append(f"https://www.ishares.com/us/products/{ISHARES_ID[t]}/fund/" + ISHARES_AJAX.format(t=t))
    tried = set()
    while urls:
        u = urls.pop(0)
        if u in tried or len(tried) >= 4:
            continue
        tried.add(u)
        try:
            text = get(u)
        except Exception as e:
            log(f"{t}: {str(e)[:100]}")
            continue
        rows = parse_rows(text)
        if rows:
            return rows, as_of(text)
        link = csv_link(text, t) if "<html" in text[:3000].lower() else None
        if link:
            urls.insert(0, link if link.startswith("http") else "https://www.ishares.com" + (link if link.startswith("/") else "/" + link))
            continue
        log(f"{t}: Antwort ohne Bestandsliste ({len(text)} Zeichen, Anfang {text[:60]!r}) von {u[:160]}")
        hits = sorted(set(re.findall(r"[^\"'\s<>]{0,140}\.ajax[^\"'\s<>]{0,160}", text)))[:6]
        hits += sorted(set(re.findall(r"[^\"'\s<>]{0,60}(?:holdings|fileType)[^\"'\s<>]{0,100}", text)))[:6]
        log(f"{t}: Links auf der Seite: {hits}")
    return None, None


def rows_from_json(o):
    """Bestände aus einer JSON-Antwort: Liste von Einträgen mit Gewicht und Name suchen."""
    best = []

    def walk(x):
        nonlocal best
        if isinstance(x, list) and x and all(isinstance(e, dict) for e in x[:5]):
            out = []
            for e in x:
                low = {k.lower(): v for k, v in e.items()}
                w = next((low[k] for k in low if "weight" in k and isinstance(low[k], (int, float, str))), None)
                n = next((low[k] for k in ("issuername", "securityname", "name", "holdingname", "description") if isinstance(low.get(k), str)), None)
                tk = next((low[k] for k in ("ticker", "holdingticker", "symbol") if isinstance(low.get(k), str)), "")
                w = fnum(w)
                if n and w and w > 0:
                    out.append([n.strip()[:60], tk.strip()[:14], round(w, 3), str(low.get("sector") or low.get("gicssector") or "")[:30], ""])
            if len(out) > len(best):
                best = out
        if isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(o)
    if best and sum(r[2] for r in best) < 2:  # Gewichte als Bruch statt Prozent
        for r in best:
            r[2] = round(r[2] * 100, 3)
    return best


def fetch_invesco(t):
    urls = [f"https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/{t}/holdings/fund?idType=ticker&interval=monthly&productType=ETF",
            f"https://www.invesco.com/us/financial-products/etfs/holdings/main/holdings/0?audienceType=Investor&action=download&ticker={t}"]
    for u in urls:
        try:
            text = get(u)
        except Exception as e:
            log(f"{t} (Invesco): {str(e)[:100]}")
            continue
        rows = []
        if text.lstrip().startswith(("{", "[")):
            try:
                rows = rows_from_json(json.loads(text))
            except ValueError:
                rows = []
        else:
            rows = parse_rows(text)
        if rows:
            m = re.search(r"(20\d\d)-(\d\d)-(\d\d)", text[:6000]) or None
            d = m.group(0) if m else NOW.date().isoformat()
            return rows, d
        log(f"{t} (Invesco): Antwort ohne Bestandsliste ({len(text)} Zeichen, Anfang {text[:60]!r})")
        if text.lstrip().startswith("{"):
            try:
                o = json.loads(text)
                log(f"{t} (Invesco) Schlüssel: " + ", ".join(f"{k}:{type(v).__name__}{'[' + str(len(v)) + ']' if isinstance(v, (list, dict)) else ''}" for k, v in o.items())[:600])
                for k, v in o.items():
                    if isinstance(v, list) and v and isinstance(v[0], dict):
                        log(f"{t} (Invesco) {k}[0]: {json.dumps(v[0])[:500]}")
            except ValueError:
                pass
    return None, None


def merge_classes(rows):
    """Aktien mit mehreren Klassen (Alphabet A und C) bleiben getrennt; die Seite fasst sie über den Namen zusammen."""
    rows.sort(key=lambda r: -r[2])
    return rows


def main():
    cfg = json.loads(CFG.read_text(encoding="utf-8"))
    try:
        old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    except ValueError:
        old = {}
    prev = {k["id"]: k for k in old.get("koerbe", [])}
    pages = None
    out, n_new = [], 0
    for k in cfg["koerbe"]:
        o = prev.get(k["id"]) or {}
        ref = k.get("ref") or k.get("ref_invesco")
        item = {"id": k["id"], "name": k["name"], "muster": k["muster"], "ref": ref, "nah": bool(k.get("nah"))}
        fresh = o.get("chk") and NOW - datetime.fromisoformat(o["chk"]) < MAX_AGE and o.get("src") != "schaetzung"
        rows, d, src = None, None, None
        if ref and not fresh:
            if k.get("ref_invesco"):
                rows, d = fetch_invesco(k["ref_invesco"])
                src = "invesco"
            else:
                if pages is None:
                    pages = ishares_pages()
                rows, d = fetch_ishares(k["ref"], pages)
                src = "ishares"
            time.sleep(1.0)
        if rows:
            rows = merge_classes(rows)
            top = rows[:KEEP]
            tot = sum(r[2] for r in rows)
            item.update({"src": src, "d": d, "chk": NOW.isoformat(timespec="seconds"), "n": len(rows),
                         "h": top, "rest": round(max(0.0, tot - sum(r[2] for r in top)), 2), "sum": round(tot, 1)})
            n_new += 1
            log(f"{k['id']}: {len(rows)} Titel von {ref} ({src}, Stand {d}), grösster {top[0][0]} {top[0][2]} %")
        elif o.get("h") and o.get("src") != "schaetzung":
            item.update({kk: o[kk] for kk in ("src", "d", "chk", "n", "h", "rest", "sum") if kk in o})
            if not fresh:
                log(f"{k['id']}: Abruf gescheitert, letzte Liste vom {o.get('d')} bleibt")
        elif k.get("start"):
            h = [[n, t, w, "", ""] for n, t, w in k["start"]]
            item.update({"src": "schaetzung", "d": "2025-12-31", "h": h, "n": None, "rest": round(100 - sum(x[2] for x in h), 1), "sum": 100})
            log(f"{k['id']}: keine Liste, Schätzwerte aus der Konfiguration")
        else:
            log(f"{k['id']}: keine Liste")  # bleibt drin, damit passende ETFs nicht einem anderen Korb zufallen
        out.append(item)
    res = {"generated": NOW.isoformat(timespec="seconds"), "ohne": cfg.get("ohne", []), "koerbe": out}
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    live = sum(1 for k in out if k.get("src") in ("ishares", "invesco"))
    log(f"durchleuchtung.json: {len(out)} Körbe, {live} mit echter Bestandsliste, {n_new} neu geholt, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    sys.exit(main())
