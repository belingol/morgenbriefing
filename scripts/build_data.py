"""Holt jeden Morgen Earnings, Handelstage und Schlagzeilen und schreibt site/data.json.

Quellen: Finnhub (Earnings, News), Marketaux (News zu Schweiz/Asien, adaptive Watchlist), Gratis-RSS-Feeds
(config/rss.json: Yahoo Finance, CNBC, finews.ch, NZZ usw. und Yahoo-Schlagzeilen pro Titel),
exchange_calendars (Handelstage und Feiertage, offline), CoinGecko (Top-3-Krypto, ohne Key).
Keys kommen aus den Umgebungsvariablen FINNHUB_KEY und MARKETAUX_KEY.
"""
import html
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "watchlist.json"
RSS_CONFIG = ROOT / "config" / "rss.json"
STATE = ROOT / "data" / "state.json"
OUT = ROOT / "site" / "data.json"

ZRH = ZoneInfo("Europe/Zurich")
FH_KEY = os.environ.get("FINNHUB_KEY", "")
MX_KEY = os.environ.get("MARKETAUX_KEY", "")
NOW = datetime.now(timezone.utc)
TODAY = NOW.astimezone(ZRH).date()
DAYS = [TODAY + timedelta(days=i) for i in range(7)]
NEWS_HOURS = 30

EXCH = {  # Kalender-ID -> (Anzeigename, Markt)
    "XNYS": ("New York", "us"),
    "XSWX": ("SIX", "ch"),
    "XTKS": ("Tokio", "asia"),
    "XHKG": ("Hongkong", "asia"),
    "XSHG": ("Shanghai", "asia"),
}
HOLIDAY_DE = {
    "new year": "Neujahr", "christmas eve": "Heiligabend", "christmas": "Weihnachten",
    "boxing": "Stephanstag", "st. stephen": "Stephanstag", "new year's eve": "Silvester",
    "good friday": "Karfreitag", "easter monday": "Ostermontag", "ascension": "Auffahrt",
    "whit monday": "Pfingstmontag", "labour": "Tag der Arbeit", "labor day": "Labor Day",
    "national day": "Nationalfeiertag", "thanksgiving": "Thanksgiving",
}
NOT_TICKERS = {"CEO", "CFO", "AI", "ETF", "IPO", "US", "USA", "EU", "UK", "GDP", "CPI", "ECB", "SNB", "FED", "SEC", "DOJ", "FDA", "EPS",
               "ESG", "EV", "IT", "PE", "OK", "A", "I", "Q", "NYSE", "FTC", "IMF", "OPEC", "BOJ", "ATH", "YOY", "API", "AGM",
               "AWS", "GPU", "GPUS", "CPU", "TPU", "CAGR", "AP", "ROI", "EBITDA", "TAM", "LLM", "HBM", "DRAM", "NAND", "YTD", "QOQ", "DCBBS",
               "ADR", "ADRS", "REIT", "NAV", "AUM", "CEOS", "M", "B", "K", "TV", "PC", "AR", "VR", "IOT", "SAAS", "OTC", "ETH", "BTC", "USD", "EUR", "CHF"}
WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]

log_lines = []


def log(msg):
    print(msg, flush=True)
    log_lines.append(msg)


# ---------------------------------------------------------------- HTTP
_last_fh = [0.0]


_last_http = [None]


def get_json(url, params, *, finnhub=False, tries=3):
    if finnhub:  # Finnhub frei: 60 Abrufe pro Minute
        wait = 1.05 - (time.time() - _last_fh[0])
        if wait > 0:
            time.sleep(wait)
        _last_fh[0] = time.time()
    full = url + "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            req = urllib.request.Request(full, headers={"User-Agent": "morgenbriefing/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            _last_http[0] = e.code
            if e.code == 429 and i < tries - 1:
                time.sleep(20)
                continue
            body = e.read()[:200].decode("utf-8", "replace")
            log(f"HTTP {e.code} bei {url}: {body}")
            return None
        except Exception as e:  # Netzwerkfehler
            if i < tries - 1:
                time.sleep(3)
                continue
            log(f"Fehler bei {url}: {e}")
            return None


def fh(path, **params):
    if not FH_KEY:
        return None
    params["token"] = FH_KEY
    return get_json("https://finnhub.io/api/v1/" + path, params, finnhub=True)


# ---------------------------------------------------------------- RSS
_TAG = re.compile(r"<[^>]+>")


def _clean(t):
    return re.sub(r"\s+", " ", html.unescape(_TAG.sub(" ", html.unescape(t or "")))).strip()


def _local(tag):
    return tag.rsplit("}", 1)[-1]


def _ts(v):
    v = (v or "").strip()
    if not v:
        return None
    try:
        d = parsedate_to_datetime(v)
    except Exception:
        try:
            d = datetime.fromisoformat(v.replace("Z", "+00:00"))
        except Exception:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.timestamp()


def rss_items(url, tries=2):
    """Liest einen RSS- oder Atom-Feed. Gibt eine Liste (t, titel, text, quelle, link) zurück, None bei Fehler."""
    data = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; morgenbriefing/1.0; +https://github.com)",
                                                       "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"})
            with urllib.request.urlopen(req, timeout=20) as r:
                data = r.read(3_000_000)
            break
        except Exception as e:
            if i == tries - 1:
                return None, f"{type(e).__name__}: {str(e)[:80]}"
            time.sleep(2)
    try:
        root = ET.fromstring(data)
    except ET.ParseError as e:
        return None, f"kein gültiges RSS ({str(e)[:60]})"
    out = []
    for el in root.iter():
        if _local(el.tag) not in ("item", "entry"):
            continue
        f = {}
        for c in el:
            k = _local(c.tag)
            if k == "link" and c.get("href"):
                f.setdefault("link", c.get("href"))
            elif k not in f:
                f[k] = c.text or ""
        title = _clean(f.get("title"))
        t = _ts(f.get("pubDate") or f.get("published") or f.get("updated") or f.get("date"))
        if not title or t is None:
            continue
        src = _clean(f.get("source"))
        out.append((t, title, _clean(f.get("description") or f.get("summary") or f.get("encoded"))[:400], src, (f.get("link") or "").strip()))
    return out, None


def fetch_feeds(jobs, workers=8):
    """jobs: Liste von (schlüssel, url). Holt parallel, Ergebnis {schlüssel: (items, fehler)}."""
    with ThreadPoolExecutor(workers) as ex:
        res = list(ex.map(lambda j: rss_items(j[1]), jobs))
    return {k: r for (k, _), r in zip(jobs, res)}


mx_used = [0]
mx_blocked = [False]


def mx(path, budget, **params):
    if not MX_KEY or mx_used[0] >= budget or mx_blocked[0]:
        return None
    mx_used[0] += 1
    params["api_token"] = MX_KEY
    _last_http[0] = None
    res = get_json("https://api.marketaux.com/v1/" + path, params, tries=1)
    if _last_http[0] in (402, 429):
        # Tageslimit erreicht: keine weiteren Abrufe in diesem Lauf, die bisherigen Artikel bleiben
        mx_blocked[0] = True
    return res


def mx_slim(a):
    """Nur die Felder, die das Briefing braucht, damit der Zwischenspeicher in state.json klein bleibt."""
    return {"published_at": a.get("published_at"), "title": a.get("title"), "description": (a.get("description") or a.get("snippet") or "")[:300],
            "source": a.get("source"), "url": a.get("url"),
            "entities": [{k: e.get(k) for k in ("symbol", "type", "country", "sentiment_score")} for e in a.get("entities") or []]}


# ---------------------------------------------------------------- Wirtschaftskalender
# Wochenkalender von Forex Factory (frei, ohne Key). Enthält Termin, Erwartung und Vorwert, aber nicht den Ist-Wert.
MAKRO_URLS = ["https://nfs.faireconomy.media/ff_calendar_thisweek.json", "https://nfs.faireconomy.media/ff_calendar_nextweek.json"]
MAKRO_LAND = {"USD": ("us", "USA"), "CHF": ("ch", "Schweiz"), "EUR": ("fx", "Eurozone"), "GBP": ("fx", "Grossbritannien"),
              "JPY": ("asia", "Japan"), "CNY": ("asia", "China")}
MAKRO_DE = [  # (Teil des englischen Titels, deutscher Titel), der erste Treffer gilt
    ("Federal Funds Rate", "Zinsentscheid der Fed"), ("FOMC Statement", "Fed: Zinsbeschluss und Erklärung"),
    ("FOMC Press Conference", "Fed: Pressekonferenz"), ("FOMC Meeting Minutes", "Fed: Protokoll der letzten Sitzung"),
    ("FOMC Economic Projections", "Fed: Prognosen"), ("SNB Policy Rate", "Zinsentscheid der SNB"),
    ("SNB Monetary Policy Assessment", "SNB: geldpolitische Lagebeurteilung"), ("SNB Press Conference", "SNB: Pressekonferenz"),
    ("Main Refinancing Rate", "Zinsentscheid der EZB"), ("Monetary Policy Statement", "EZB: geldpolitische Erklärung"),
    ("ECB Press Conference", "EZB: Pressekonferenz"), ("Official Bank Rate", "Zinsentscheid der Bank of England"),
    ("BOJ Policy Rate", "Zinsentscheid der Bank of Japan"), ("Monetary Policy Statement", "Geldpolitische Erklärung"),
    ("Core PCE Price Index", "PCE-Kerninflation"), ("Core CPI", "Kerninflation (Verbraucherpreise)"),
    ("CPI Flash Estimate", "Inflation, erste Schätzung"), ("Core PPI", "Kern-Erzeugerpreise"), ("PPI", "Erzeugerpreise"),
    ("CPI", "Inflation (Verbraucherpreise)"), ("ADP Non-Farm Employment Change", "ADP-Beschäftigung"),
    ("Non-Farm Employment Change", "Arbeitsmarktbericht: neue Stellen"), ("Unemployment Claims", "Erstanträge auf Arbeitslosenhilfe"),
    ("Unemployment Rate", "Arbeitslosenquote"), ("Average Hourly Earnings", "Stundenlöhne"), ("JOLTS Job Openings", "Offene Stellen (JOLTS)"),
    ("Claimant Count Change", "Arbeitslosenzahl"), ("Advance GDP", "BIP, erste Schätzung"), ("Prelim GDP", "BIP, vorläufig"),
    ("Final GDP", "BIP, endgültig"), ("GDP", "Bruttoinlandprodukt"), ("ISM Manufacturing PMI", "ISM Einkaufsmanager Industrie"),
    ("ISM Services PMI", "ISM Einkaufsmanager Dienstleister"), ("Manufacturing PMI", "Einkaufsmanager Industrie"),
    ("Services PMI", "Einkaufsmanager Dienstleister"), ("Core Retail Sales", "Detailhandel ohne Autos"), ("Retail Sales", "Detailhandelsumsätze"),
    ("Prelim UoM Consumer Sentiment", "Konsumstimmung Uni Michigan"), ("CB Consumer Confidence", "Verbrauchervertrauen"),
    ("Trade Balance", "Handelsbilanz"), ("Industrial Production", "Industrieproduktion"), ("Building Permits", "Baugenehmigungen"),
    ("Durable Goods Orders", "Aufträge langlebiger Güter"), ("Crude Oil Inventories", "Öl-Lagerbestände (USA)"),
    ("Empire State Manufacturing", "Empire State Industrie-Index"), ("Philly Fed Manufacturing", "Philly-Fed Industrie-Index"),
    ("German ifo Business Climate", "ifo-Geschäftsklima Deutschland"), ("German ZEW Economic Sentiment", "ZEW-Konjunkturerwartungen"),
    ("KOF Economic Barometer", "KOF-Konjunkturbarometer"), ("Tankan", "Tankan-Bericht der Bank of Japan"),
]
MAKRO_THEMA = [("Zins", "Zinsen"), ("Fed", "Zinsen"), ("EZB", "Zinsen"), ("SNB", "Zinsen"), ("Bank of", "Zinsen"),
               ("nflation", "Inflation"), ("preise", "Inflation"), ("PCE", "Inflation"), ("Arbeits", "Arbeitsmarkt"),
               ("Stellen", "Arbeitsmarkt"), ("Löhne", "Arbeitsmarkt"), ("Beschäftigung", "Arbeitsmarkt"), ("BIP", "Wachstum"),
               ("Bruttoinland", "Wachstum")]


MAKRO_LAENDER = {"German ": "Deutschland: ", "French ": "Frankreich: ", "Italian ": "Italien: ", "Spanish ": "Spanien: "}
MAKRO_PERSON = {"Fed Chair": "Fed-Chef", "FOMC Member": "Fed-Mitglied", "ECB President": "EZB-Präsidentin", "SNB Chairman": "SNB-Präsident",
                "BOE Gov": "BoE-Gouverneur", "BOJ Gov": "BoJ-Gouverneur"}


def makro_de(title):
    pre = next((de for en, de in MAKRO_LAENDER.items() if title.startswith(en)), "")
    if title.endswith("Speaks"):
        who = title[:-len("Speaks")].strip()
        for en, de in MAKRO_PERSON.items():
            who = who.replace(en, de)
        return who + " spricht"
    for en, de in MAKRO_DE:
        if en.lower() in title.lower():
            extra = " zum Vorjahr" if "y/y" in title else " zum Vormonat" if "m/m" in title else " zum Vorquartal" if "q/q" in title else ""
            return pre + de + extra
    return title


def makro_events():
    """Wichtige Wirtschaftsdaten (hohe Wirkung, bei USA, Schweiz und Eurozone auch mittlere) für die nächsten 7 Tage."""
    out, seen = [], set()
    keys = {d.isoformat() for d in DAYS}
    for url in MAKRO_URLS:
        res = get_json(url, {}, tries=2)
        if not isinstance(res, list):
            continue
        for x in res:
            land = MAKRO_LAND.get(x.get("country"))
            imp = x.get("impact")
            if not land or imp not in ("High", "Medium") or (imp == "Medium" and x.get("country") not in ("USD", "CHF", "EUR")):
                continue
            try:
                dt = datetime.fromisoformat(x["date"]).astimezone(ZRH)
            except (KeyError, ValueError):
                continue
            d = dt.date().isoformat()
            if d not in keys:
                continue
            title = makro_de(x.get("title") or "")
            key = (d, dt.strftime("%H:%M"), x.get("country"), title)
            if key in seen:
                continue
            seen.add(key)
            parts = [land[1]]
            if x.get("forecast"):
                parts.append(f"erwartet {x['forecast']}")
            if x.get("previous"):
                parts.append(f"vorher {x['previous']}")
            thema = next((t for k, t in MAKRO_THEMA if k in title), "Konjunktur")
            allday = dt.hour == 0 and dt.minute == 0 and imp != "High"
            out.append({"d": d, "t": "" if allday else dt.strftime("%H:%M"), "m": land[0], "k": "makro", "title": title,
                        "sub": " · ".join(parts), "imp": 3 if imp == "High" else 2, "thema": thema, "land": x.get("country"),
                        "en": x.get("title")})
        time.sleep(1)
    log(f"Wirtschaftskalender: {len(out)} Termine ({sum(1 for e in out if e['imp'] == 3)} mit hoher Wirkung)")
    return out


# ---------------------------------------------------------------- Watchlist-Abgleich
def alias_regex(aliases, case_sensitive=True):
    parts = [re.escape(a) for a in aliases if a]
    if not parts:
        return None
    return re.compile(r"(?<![\w$])(?:" + "|".join(parts) + r")(?![\w])", 0 if case_sensitive else re.I)


class Matcher:
    def __init__(self, items):
        self.items = []
        for it in items:
            rx = []
            if it.get("aliases"):
                rx.append(alias_regex(it["aliases"], True))
            if it.get("kw"):
                rx.append(alias_regex(it["kw"], False))
            tick = it.get("fh") or (it["id"] if re.fullmatch(r"[A-Z.]{1,6}", it["id"]) else None)
            if tick:
                rx.append(re.compile(r"(?:\$|\(|:\s?)" + re.escape(tick) + r"\b"))
            self.items.append((it, [r for r in rx if r]))

    def match(self, text):
        for it, rxs in self.items:
            for r in rxs:
                if r.search(text):
                    return it
        return None


KW = {
    "crypto": alias_regex(["bitcoin", "crypto", "cryptocurrency", "ethereum", "stablecoin", "blockchain", "btc", "xrp", "solana", "coinbase", "binance"], False),
    "cmd": alias_regex(["oil", "crude", "brent", "wti", "opec", "gold", "silver", "copper", "commodity", "commodities", "natural gas", "bullion"], False),
    "ch": alias_regex(["swiss", "switzerland", "smi", "zurich", "snb", "franc"], False),
    "asia": alias_regex(["china", "chinese", "japan", "japanese", "nikkei", "hang seng", "hong kong", "tokyo", "korea", "korean", "kospi",
                         "taiwan", "taiwanese", "india", "indian", "sensex", "nifty", "shanghai", "beijing", "boj", "bank of japan", "pboc",
                         "yen", "yuan", "asia", "asian", "singapore"], False),
    "fx": alias_regex(["forex", "currency", "currencies", "dollar index", "eur/usd", "usd/chf", "eur/chf", "usd/jpy", "sterling"], False),
}
PRIO = re.compile(r"\b(Fed|FOMC|ECB|SNB|BOJ|Bank of Japan|PBOC|rate (?:cut|hike|decision)s?|interest rates?|inflation|CPI|jobs report|payrolls|"
                  r"tariffs?|sanctions?|guidance|outlook|beats?|miss(?:es|ed)?|profit warning|downgrades?d?|upgrades?d?|acqui(?:re|res|sition)|"
                  r"merger|takeover|buyout|bankrupt\w*|lawsuit|probe|antitrust|recall|record high|plunges?d?|soars?|surges?d?|crash\w*|halts?)\b", re.I)


def classify(text, category, watch):
    if watch:
        return watch["market"]
    if category == "crypto":
        return "crypto"
    if category in ("forex", "fx"):
        return "fx"
    if category in ("ch", "asia", "cmd"):
        return category
    for m in ("crypto", "cmd", "ch", "asia", "fx"):
        if KW[m].search(text):
            return m
    return "us"


# ---------------------------------------------------------------- Earnings-Details
# Wie oft eine Firma die Erwartung erreicht: eigene Treffer der letzten Quartale, gemischt mit dem Marktdurchschnitt
# (rund 3 von 4 grossen US-Firmen erreichen oder schlagen die Gewinnschätzung, beim Umsatz etwa 6 von 10).
EPS_BASE, REV_BASE, PRIOR_K = 0.75, 0.6, 4
EARN_MAX_CALLS = 35       # Finnhub stock/earnings pro Lauf
EARN_CACHE_DAYS = 5


def _num(v):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def earn_fields(e):
    """Schätzung und, falls schon gemeldet, Ist-Zahlen aus dem Earnings-Kalender."""
    rev = _num(e.get("revenueEstimate"))
    est = {"eps": _num(e.get("epsEstimate")), "rev": round(rev) if rev is not None else None, "hour": e.get("hour") or "",
           "q": e.get("quarter"), "y": e.get("year")}
    ra = _num(e.get("revenueActual"))
    act = {"eps": _num(e.get("epsActual")), "rev": round(ra) if ra is not None else None}
    return est, (act if act["eps"] is not None or act["rev"] is not None else None)


def earn_hist_rows(res):
    rows = []
    for r in res if isinstance(res, list) else []:
        a, e = _num(r.get("actual")), _num(r.get("estimate"))
        if not r.get("period") or a is None or e is None:
            continue
        s = _num(r.get("surprisePercent"))
        if s is None and e:
            s = (a - e) / abs(e) * 100
        rows.append({"p": str(r["period"])[:10], "a": round(a, 4), "e": round(e, 4), "s": round(s, 2) if s is not None else None})
    rows.sort(key=lambda h: h["p"])
    return rows[-8:]


def earn_prob(hist):
    rows = [h for h in hist or [] if h.get("a") is not None and h.get("e") is not None]
    n = len(rows)
    beats = sum(1 for h in rows if h["a"] >= h["e"] - 0.005)
    surp = [max(-100.0, min(100.0, h["s"])) for h in rows if h.get("s") is not None]
    return {"eps": round((beats + EPS_BASE * PRIOR_K) / (n + PRIOR_K), 3), "rev": REV_BASE, "rev_base_only": True,
            "n": n, "beats": beats, "avg": round(sum(surp) / len(surp), 2) if surp else None,
            "base_eps": EPS_BASE, "base_rev": REV_BASE, "k": PRIOR_K}


def earn_details(events, cache):
    """Ergänzt die gezeigten Earnings um Treffer-Historie und Wahrscheinlichkeit. Bricht den Lauf nie ab."""
    now = NOW.timestamp()
    order = sorted(events, key=lambda ev: (ev.get("w") is None, ev["d"], -((ev.get("est") or {}).get("rev") or 0)))
    calls = 0
    for ev in order:
        try:
            sym = ev.get("tk")
            c = cache.get(sym) if sym else None
            day_ts = datetime.fromisoformat(ev["d"]).replace(tzinfo=ZRH).timestamp()
            stale = not c or now - c.get("t", 0) > EARN_CACHE_DAYS * 86400 or (ev.get("act") and c.get("t", 0) < day_ts)
            if sym and stale and FH_KEY and calls < EARN_MAX_CALLS:
                calls += 1
                res = fh("stock/earnings", symbol=sym)
                if isinstance(res, list):
                    c = {"t": int(now), "h": earn_hist_rows(res)}
                    cache[sym] = c
            if c and c.get("h"):
                ev["hist"] = c["h"]
            ev["prob"] = earn_prob(ev.get("hist"))
        except Exception as ex:  # einzelne Firma ohne Details, der Rest läuft weiter
            log(f"Earnings-Details {ev.get('tk')}: {ex}")
    log(f"Earnings-Details: {calls} Abrufe, {sum(1 for e in events if e.get('hist'))} von {len(events)} mit Historie")
    cutoff = now - 30 * 86400
    keep = sorted(((s, v) for s, v in cache.items() if v.get("t", 0) >= cutoff), key=lambda kv: -kv[1]["t"])[:400]
    return dict(keep)


# ---------------------------------------------------------------- Handelstage
def trading_calendar():
    import exchange_calendars as xc
    import pandas as pd

    start, end = DAYS[0], DAYS[0] + timedelta(days=60)
    out = {}  # cal -> {iso: {"status": open|closed|early, "close": "HH:MM", "name": str}}
    for cid in EXCH:
        cal = xc.get_calendar(cid)
        names = {}
        try:
            ser = cal.regular_holidays.holidays(pd.Timestamp(start), pd.Timestamp(end), return_name=True)
            for ts, nm in ser.items():
                names[ts.date().isoformat()] = de_name(nm)
        except Exception:
            pass
        last = cal.last_session.date()
        early = {d.date() for d in cal.early_closes if start <= d.date() <= end}
        days = {}
        d = start
        while d <= end:
            iso = d.isoformat()
            if d.weekday() < 5:
                if d > last:
                    days[iso] = {"status": "unknown"}
                elif not cal.is_session(pd.Timestamp(d)):
                    days[iso] = {"status": "closed", "name": names.get(iso, "Feiertag")}
                elif d in early:
                    close = cal.session_close(pd.Timestamp(d)).tz_convert(ZRH).strftime("%H:%M")
                    days[iso] = {"status": "early", "close": close, "name": names.get(iso, "")}
                else:
                    days[iso] = {"status": "open"}
            d += timedelta(days=1)
        out[cid] = days
    return out


def de_name(nm):
    nm = re.sub(r"\s*\(.*?\)", "", str(nm)).strip()
    low = nm.lower()
    for k in sorted(HOLIDAY_DE, key=len, reverse=True):
        if k in low:
            return HOLIDAY_DE[k]
    return str(nm)


def fmt_day(d):
    return f"{WD[d.weekday()]} {d.day}.{d.month}."


def trading_events(cal):
    ev = []
    for d in DAYS:
        iso = d.isoformat()
        for cid, (name, m) in EXCH.items():
            x = cal[cid].get(iso)
            if not x:
                continue
            if x["status"] == "closed":
                ev.append({"d": iso, "t": "", "m": m, "k": "trading", "title": f"{name} geschlossen", "sub": x.get("name") or "Feiertag"})
            elif x["status"] == "early":
                ev.append({"d": iso, "t": x["close"], "m": m, "k": "trading", "title": f"{name} schließt früher um {x['close']}",
                           "sub": x.get("name") or "verkürzter Handelstag"})
        wd = d.weekday()
        if wd == 4:
            ev.append({"d": iso, "t": "23:00", "m": "fx", "k": "trading", "title": "Forex schließt fürs Wochenende", "sub": "Wiedereröffnung So 23:00"})
            ev.append({"d": iso, "t": "23:00", "m": "cmd", "k": "trading", "title": "Gold und Öl: Wochenschluss an der CME", "sub": "Wiedereröffnung Mo 00:00"})
        elif wd == 5:
            ev.append({"d": iso, "t": "", "m": "crypto", "k": "trading", "title": "Nur Krypto handelt", "sub": "Aktienbörsen, Forex und Rohstoffe geschlossen"})
        elif wd == 6:
            ev.append({"d": iso, "t": "23:00", "m": "fx", "k": "trading", "title": "Forex öffnet in Sydney", "sub": "Start in die neue Handelswoche"})
        elif wd == 0:
            ev.append({"d": iso, "t": "00:00", "m": "cmd", "k": "trading", "title": "Gold und Öl: CME öffnet", "sub": "Start in die neue Handelswoche"})
    return ev


def holidays_ahead(cal):
    rows = []
    d = DAYS[-1] + timedelta(days=1)
    end = DAYS[0] + timedelta(days=60)
    while d <= end:
        iso = d.isoformat()
        parts, markets, names = [], set(), set()
        for cid, (name, m) in EXCH.items():
            x = cal[cid].get(iso)
            if not x:
                continue
            if x["status"] == "closed":
                parts.append(f"{name} geschlossen")
            elif x["status"] == "early":
                parts.append(f"{name} bis {x['close']}")
            else:
                continue
            markets.add(m)
            if x.get("name") and x["name"] != "Feiertag":
                names.add(x["name"])
        if parts:
            label = (" / ".join(sorted(names)) + ": " if names else "") + " · ".join(parts)
            rows.append({"d": iso, "label": fmt_day(d), "text": label, "m": sorted(markets)})
        d += timedelta(days=1)
    return rows


# ---------------------------------------------------------------- Krypto Top N
TOKENIZED = {"xaut", "paxg", "wbtc", "weth", "steth", "wsteth", "weeth", "cbbtc", "bsc-usd", "buidl", "ousg", "usyc"}
STABLE = {"usdt", "usdc", "usds", "dai", "usde", "fdusd", "tusd", "pyusd", "usd1", "busd", "frax", "usdd", "susds", "susde", "rlusd"}


def crypto_top3(n=3):
    data = get_json("https://api.coingecko.com/api/v3/coins/markets",
                    {"vs_currency": "usd", "order": "market_cap_desc", "per_page": 25, "page": 1})
    if not isinstance(data, list):
        return None
    out = []
    for c in data:
        sym, name = c.get("symbol", "").lower(), c.get("name", "")
        if sym in STABLE or sym in TOKENIZED or "wrapped" in name.lower() or "staked" in name.lower() or name.lower().startswith("wbt"):
            continue
        if not re.fullmatch(r"[a-z0-9]{2,6}", sym) or any(w in name.lower() for w in ("heloc", "tokenized", "treasury", "bridged")):
            continue  # z. B. tokenisierte Kredite oder Anleihen, keine Kryptowährung im üblichen Sinn
        out.append({"id": sym.upper(), "name": name, "symbol": sym})
        if len(out) == n:
            break
    return out


# ---------------------------------------------------------------- Hauptablauf
def main():
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    names_cache = state.get("names", {})
    prev_scores = state.get("scores", {})
    budget = int(os.environ.get("MARKETAUX_MAX") or cfg.get("marketaux_requests_per_run", 8))
    if not FH_KEY:
        log("Kein FINNHUB_KEY gesetzt: Earnings und die meisten News fehlen.")
    if not MX_KEY:
        log("Kein MARKETAUX_KEY gesetzt: Schweiz/Asien-News und Teile der adaptiven Watchlist fehlen.")

    fixed = cfg["items"]
    # Krypto: die N größten (ohne Stablecoins, N = crypto_count), sonst Rückfall auf die Konfiguration
    top3 = crypto_top3(int(cfg.get("crypto_count", 3)))
    if top3:
        kw_extra = {"BTC": ["bitcoin", "btc"], "ETH": ["ethereum", "ether", "eth"], "XRP": ["xrp", "ripple"], "BNB": ["bnb", "binance coin"],
                    "SOL": ["solana"], "DOGE": ["dogecoin", "doge"], "TRX": ["tron", "trx"], "ADA": ["cardano"],
                    "HYPE": ["hyperliquid"], "LINK": ["chainlink"], "SUI": ["sui network"], "XLM": ["stellar", "xlm"], "TON": ["toncoin"]}
        fixed = [i for i in fixed if "crypto3" not in i["groups"]] + [
            {"id": c["id"], "name": c["name"], "market": "crypto", "kw": kw_extra.get(c["id"], [c["name"].lower(), c["symbol"]]), "groups": ["crypto3"]}
            for c in top3]
    else:
        log("CoinGecko nicht erreichbar, Krypto-Top-Liste aus der Konfiguration.")
    fixed_ids = {i["id"] for i in fixed} | {i.get("fh") for i in fixed if i.get("fh")}

    since = NOW - timedelta(hours=NEWS_HOURS)
    raw_news = []  # dicts: t, title, summary, src, url, cat, hint(watch item)

    def add_news(t, title, summary, src, url, cat, hint=None):
        if t < since.timestamp() or not title:
            return
        raw_news.append({"t": int(t), "title": title.strip(), "summary": (summary or "").strip()[:300], "src": src or "", "url": url or "",
                         "cat": cat, "hint": hint})

    # 1) Allgemeine Finnhub-News
    for cat in ("general", "forex", "crypto", "merger"):
        res = fh("news", category=cat) or []
        for n in res:
            add_news(n.get("datetime", 0), n.get("headline"), n.get("summary"), n.get("source"), n.get("url"),
                     "top" if n.get("category") == "top news" else cat)
        log(f"Finnhub news/{cat}: {len(res)}")

    # 1b) Gratis-RSS-Feeds (config/rss.json) und Yahoo-Schlagzeilen pro Titel aus der Schweiz und Asien
    #     (Finnhub kennt dort nur ADRs oder gar nichts)
    rss_cfg = json.loads(RSS_CONFIG.read_text(encoding="utf-8")) if RSS_CONFIG.exists() else {}
    feeds = rss_cfg.get("feeds", [])
    tick_url, tick_max = rss_cfg.get("ticker_feed"), int(rss_cfg.get("ticker_max", 4))
    tick_items = [i for i in fixed if i.get("yq") and (not i.get("fh") or i["market"] in ("ch", "asia"))] if tick_url else []
    jobs = [(("f", n), f["url"]) for n, f in enumerate(feeds)]
    jobs += [(("t", i["id"]), tick_url.format(sym=urllib.parse.quote(i["yq"]))) for i in tick_items]
    got = fetch_feeds(jobs) if jobs else {}
    rss_total, bad = 0, []
    for n, f in enumerate(feeds):
        items, err = got.get(("f", n), (None, "nicht geholt"))
        if items is None:
            bad.append(f"{f['name']} ({err})")
            continue
        kept = 0
        for t, title, summ, src, url in sorted(items, key=lambda x: -x[0])[:int(f.get("max", 30))]:
            if src and title.endswith(" - " + src):  # Google News hängt die Quelle an den Titel
                title = title[:-len(src) - 3]
            before = len(raw_news)
            add_news(t, title, summ, src or f["name"], url, f.get("m") or "rss")
            kept += len(raw_news) - before
        rss_total += kept
        log(f"RSS {f['name']}: {len(items)} im Feed, {kept} aus den letzten {NEWS_HOURS} h")
    if bad:
        log("RSS ohne Antwort: " + "; ".join(bad))
    tick_kept = 0
    for it in tick_items:
        items, _ = got.get(("t", it["id"]), (None, None))
        if not items:
            continue
        own = alias_regex(it.get("aliases") or [it["name"]], True)
        kept = 0
        for t, title, summ, src, url in sorted(items, key=lambda x: -x[0]):
            if kept >= tick_max:
                break
            if own and not own.search(title) and not own.search((title + " " + summ)[:220]):
                continue
            before = len(raw_news)
            add_news(t, title, summ, src or "Yahoo Finance", url, "company", it)
            kept += len(raw_news) - before
        tick_kept += kept
    if tick_items:
        log(f"Yahoo pro Titel: {sum(1 for i in tick_items if got.get(('t', i['id']), (None,))[0] is not None)} von {len(tick_items)} Feeds geholt, {tick_kept} Artikel")
    log(f"RSS insgesamt: {rss_total + tick_kept} Artikel")

    # 2) Earnings der nächsten 7 Tage (Finnhub, nur USA im Gratis-Plan)
    # ab gestern, damit die Zahlen von gestern Abend (nach Börsenschluss) am Morgen mit Ergebnis erscheinen
    yday = (DAYS[0] - timedelta(days=1)).isoformat()
    earn = (fh("calendar/earnings", **{"from": yday, "to": DAYS[-1].isoformat()}) or {}).get("earningsCalendar", [])
    log(f"Earnings im Zeitraum: {len(earn)}")

    # 3) Adaptive Watchlist: Kandidaten sammeln
    new_scores, reasons = {}, {}

    def bump(sym, pts, why):
        if not sym or sym in fixed_ids:
            return
        new_scores[sym] = new_scores.get(sym, 0) + pts
        reasons.setdefault(sym, {}).setdefault(why, 0)
        reasons[sym][why] += 1

    # Gültige US-Kürzel (Stammaktien und ADRs), um Fehltreffer wie "(CEO)" auszuschließen
    syms = fh("stock/symbol", exchange="US") or []
    valid = {x["symbol"] for x in syms if x.get("type") in ("Common Stock", "ADR")}
    desc = {x["symbol"]: x["description"] for x in syms if x.get("symbol") in valid and x.get("description")}
    log(f"US-Kürzel geladen: {len(valid)}")
    tick_rx = re.compile(r"\((?:(?:NYSE|NASDAQ|Nasdaq|NYSE American)\s*:\s*)?\$?([A-Z]{1,5})\)|\$([A-Z]{2,5})\b")
    for e in earn:
        try:
            ed = date.fromisoformat(e["date"])
        except Exception:
            continue
        rev = e.get("revenueEstimate") or 0
        if 0 <= (ed - TODAY).days <= 2 and rev >= 5e9:
            bump(e["symbol"], 1.5 + math.log10(rev / 5e9), "earnings:" + e["date"])

    # Marketaux: zuerst Schweiz und Asien (feste Liste), dann Entdeckung neuer Titel.
    # Das Gratis-Limit ist klein: höchstens alle MX_MIN_H Stunden neu holen (Merges und Testläufe starten viele Läufe),
    # dazwischen und nach erreichtem Tageslimit die Artikel aus state.json verwenden.
    mx_cache = state.get("mx") if isinstance(state.get("mx"), dict) else {}
    min_h = float(os.environ.get("MARKETAUX_MIN_H") or cfg.get("marketaux_min_hours", 6))
    try:
        mx_age_h = (NOW - datetime.fromisoformat(mx_cache["t"])).total_seconds() / 3600
    except Exception:
        mx_age_h = 1e9
    today_utc = NOW.strftime("%Y-%m-%d")
    if mx_cache.get("block") == today_utc:
        log("Marketaux: Tageslimit heute schon erreicht, nehme die gespeicherten Artikel.")
        budget = 0
    elif mx_age_h < min_h:
        log(f"Marketaux: letzter Abruf vor {mx_age_h:.1f} h, nehme die gespeicherten Artikel (neu frühestens nach {min_h:g} h).")
        budget = 0
    # Tageszähler: das Gratis-Limit (25 Abrufe pro UTC-Tag) zählt alle Läufe zusammen, nicht pro Lauf
    day_max = int(os.environ.get("MARKETAUX_DAY_MAX") or cfg.get("marketaux_max_per_day", 20))
    used_today = int(mx_cache.get("n", 0)) if mx_cache.get("day") == today_utc else 0
    if budget > 0 and used_today + budget > day_max:
        budget = max(0, day_max - used_today)
        log(f"Marketaux: heute schon {used_today} Abrufe, höchstens noch {budget} (Tagesgrenze {day_max}).")
    pub_after = since.strftime("%Y-%m-%dT%H:%M")
    mx_groups = [[i for i in fixed if i.get("mx") and i["market"] == "ch"]]
    asia_mx = [i for i in fixed if i.get("mx") and i["market"] == "asia"]
    mx_groups += [asia_mx[:25], asia_mx[25:]]
    mx_by_sym = {i["mx"]: i for i in fixed if i.get("mx")}
    mx_articles = []
    for grp in mx_groups:
        if not grp:
            continue
        res = mx("news/all", budget, symbols=",".join(i["mx"] for i in grp), filter_entities="true", language="en", published_after=pub_after)
        if res and res.get("data"):
            mx_articles += [(a, "watch") for a in res["data"]]
    page = 1
    while mx_used[0] < budget:
        res = mx("news/all", budget, filter_entities="true", must_have_entities="true", entity_types="equity", language="en",
                 published_after=pub_after, page=page)
        if not res or not res.get("data"):
            break
        mx_articles += [(a, "discover") for a in res["data"]]
        page += 1
    if mx_used[0]:
        # Jeder Abruf zählt, auch wenn er nichts liefert: Zeitpunkt und Tageszähler immer nachführen
        mx_cache["t"] = NOW.isoformat(timespec="seconds")
        mx_cache["day"] = today_utc
        mx_cache["n"] = used_today + mx_used[0]
    if mx_articles:
        mx_cache["a"] = [[k, mx_slim(a)] for a, k in mx_articles]
    elif mx_cache.get("a"):
        mx_articles = [(a, k) for k, a in mx_cache["a"]]
    if mx_blocked[0]:
        mx_cache["block"] = today_utc
    elif mx_cache.get("block") and mx_cache["block"] != today_utc:
        mx_cache.pop("block")
        log("Marketaux: Tageslimit erreicht, weitere Abrufe erst morgen.")
    log(f"Marketaux: {mx_used[0]} Abrufe, {len(mx_articles)} Artikel" + ("" if mx_used[0] else " aus dem Zwischenspeicher"))
    for a, kind in mx_articles:
        try:
            t = datetime.fromisoformat(a["published_at"].replace("Z", "+00:00")).timestamp()
        except Exception:
            t = NOW.timestamp()
        hint = None
        for ent in a.get("entities", []):
            if ent.get("symbol") in mx_by_sym:
                hint = mx_by_sym[ent["symbol"]]
                break
        add_news(t, a.get("title"), a.get("description") or a.get("snippet"), a.get("source"), a.get("url"), "mx", hint)
        if kind == "discover":
            for ent in a.get("entities", []):
                sym = ent.get("symbol", "")
                if ent.get("type") == "equity" and ent.get("country") == "us" and re.fullmatch(r"[A-Z]{1,5}", sym):
                    bump(sym, 1 + abs(ent.get("sentiment_score") or 0), "news")

    # 4a) Firmen-News zur festen Watchlist (Finnhub company-news, US-Kürzel und ADRs).
    # Alle gelieferten Artikel werden zusätzlich nach erwähnten Kürzeln durchsucht (Entdeckung).
    frm, to = (NOW - timedelta(days=1)).date().isoformat(), NOW.date().isoformat()
    scan = {}
    per_title = int(cfg.get("company_news_per_title", 5))

    def company_news(it):
        res = fh("company-news", symbol=it["fh"], **{"from": frm, "to": to})
        if not isinstance(res, list):
            return
        own = alias_regex(it.get("aliases") or [it["name"]], True)
        kept = 0
        for n in sorted(res, key=lambda n: -n.get("datetime", 0)):
            head = n.get("headline") or ""
            if n.get("datetime", 0) >= since.timestamp():
                scan.setdefault(re.sub(r"\W+", "", head.lower())[:70], head + " " + (n.get("summary") or ""))
            if kept >= per_title or (own and not own.search(head) and not own.search((head + " " + (n.get("summary") or ""))[:220])):
                continue
            add_news(n.get("datetime", 0), head, n.get("summary"), n.get("source"), n.get("url"), "company", it)
            kept += 1

    # Finnhub erlaubt 60 Abrufe pro Minute (gut 3 Minuten für alle Titel); ist die Liste grösser als das Maximum, reihum
    news_items = [i for i in fixed if i.get("fh")]
    cap = int(os.environ.get("NEWS_MAX") or cfg.get("company_news_per_run", 260))
    if len(news_items) > cap:
        slot = NOW.toordinal() * 2 + (NOW.hour >= 9)
        off = (slot * cap) % len(news_items)
        news_items = (news_items[off:] + news_items[:off])[:cap]
        log(f"Firmen-News: {cap} von {len([i for i in fixed if i.get('fh')])} Titeln in diesem Lauf (reihum)")
    for it in news_items:
        company_news(it)
    for n in raw_news:
        scan.setdefault(re.sub(r"\W+", "", n["title"].lower())[:70], n["title"] + " " + n["summary"])
    for text in scan.values():
        found = set()
        for a, b in tick_rx.findall(text):
            sym = a or b
            if sym not in NOT_TICKERS and (sym in valid or (not valid and len(sym) >= 2)):
                found.add(sym)
        for sym in found:
            bump(sym, 1.0, "news")
    log(f"Artikel nach Kürzeln durchsucht: {len(scan)}")

    scores = {}
    for s in set(prev_scores) | set(new_scores):
        if s in fixed_ids:
            continue
        v = 0.5 * prev_scores.get(s, 0) + new_scores.get(s, 0)
        if v >= 0.3:
            scores[s] = round(v, 3)
    size = int(cfg.get("adaptive_size", 15))
    adaptive_syms = [s for s, _ in sorted(scores.items(), key=lambda kv: -kv[1])][:size]

    # Namen für adaptive Titel und große Earnings nachschlagen (Finnhub profile2, nur USA)
    big_earn = sorted(earn, key=lambda e: -(e.get("revenueEstimate") or 0))
    need_names = adaptive_syms + [e["symbol"] for e in big_earn[:60]]
    looked = 0
    for s in need_names:
        if s in names_cache:
            continue
        if looked >= 45:
            if s in desc:
                names_cache[s] = desc[s]
            continue
        p = fh("stock/profile2", symbol=s) or {}
        names_cache[s] = p.get("name") or s
        looked += 1

    def short_name(n):
        n = re.sub(r",?\s+(Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|Holdings?|Group|plc|PLC|SA|AG|NV|LLC|LP|Class [A-Z])\.?$", "", n or "").strip()
        n = re.sub(r",?\s+(Inc|Corp|Co|Ltd|Holdings?)\.?$", "", n).strip()
        n = re.sub(r"\s*[&,]$", "", n).strip()
        return n.title() if n.isupper() and len(n) > 4 else n

    adaptive = []
    for s in adaptive_syms:
        nm = short_name(names_cache.get(s, s))
        r = reasons.get(s, {})
        bits = []
        for k in r:
            if k.startswith("earnings:"):
                bits.append("Earnings " + fmt_day(date.fromisoformat(k.split(":", 1)[1])))
        if r.get("news"):
            bits.append(f"{r['news']} Meldung{'en' if r['news'] != 1 else ''} in 24 h")
        if not bits:
            bits.append("in den letzten Tagen oft in den News")
        adaptive.append({"id": s, "name": nm, "market": "us", "fh": s, "aliases": [nm] if len(nm) > 2 else [], "groups": ["adaptive"],
                         "reason": " · ".join(bits), "score": scores[s]})

    # 4b) Firmen-News für die adaptiven Titel
    for it in adaptive:
        company_news(it)

    # 5) Schlagzeilen zusammenführen
    matcher_fixed = Matcher(fixed)
    matcher_adapt = Matcher(adaptive)
    seen, news = set(), []
    for n in sorted(raw_news, key=lambda n: -n["t"]):
        key = re.sub(r"\W+", "", n["title"].lower())[:70]
        if key in seen:
            continue
        seen.add(key)
        text = n["title"] + " " + n["summary"][:160]
        w = n["hint"] or matcher_fixed.match(n["title"]) or matcher_adapt.match(n["title"]) or matcher_fixed.match(text)
        m = classify(text, n["cat"], w)
        prio = bool(PRIO.search(n["title"])) and (w is not None or n["cat"] == "top")
        news.append({"t": n["t"], "m": m, "title": n["title"], "sub": n["summary"][:220], "src": n["src"], "url": n["url"],
                     "w": w["name"] if w else None, "wid": w["id"] if w else None, "adaptive": bool(w and "adaptive" in w.get("groups", [])), "prio": prio})
    # Watchlist-Treffer bevorzugen, dann neueste
    watch_news = [n for n in news if n["w"]]
    other_news = [n for n in news if not n["w"]]
    news = sorted(watch_news[:450] + other_news[:300], key=lambda n: -n["t"])
    log(f"Schlagzeilen: {len(news)} (davon {len(watch_news)} zur Watchlist)")

    # 6) Earnings-Termine aufbereiten
    watch_by_tick = {}
    for it in fixed + adaptive:
        for k in (it["id"], it.get("fh")):
            if k:
                watch_by_tick[k] = it
    hour_txt = {"bmo": ("VOR", 1, "vor Börseneröffnung"), "amc": ("NACH", 3, "nach Börsenschluss"), "dmh": ("TAG", 2, "während des Handels")}
    per_day = {}
    for e in big_earn:
        sym, d = e["symbol"], e["date"]
        w = watch_by_tick.get(sym)
        rev = e.get("revenueEstimate") or 0
        if not w and rev < 1e9:
            continue
        late = d == yday
        if late and e.get("epsActual") is None and e.get("revenueActual") is None:
            continue  # von gestern nur, was schon gemeldet ist
        per_day.setdefault(d, [])
        if not w and sum(1 for x in per_day[d] if not x["w"]) >= 10:
            continue
        t, sk, when = hour_txt.get(e.get("hour") or "", ("–", 4, "Zeitpunkt offen"))
        if late:
            t, sk, when = "GEST.", 0, "gestern gemeldet"
        sub = f"{when}"
        if rev:
            sub += f" · Umsatz erwartet {rev / 1e9:.1f} Mrd. $" if rev >= 1e9 else f" · Umsatz erwartet {rev / 1e6:.0f} Mio. $"
        if e.get("epsEstimate") is not None:
            sub += f" · Gewinn/Aktie erwartet {e['epsEstimate']:.2f} $"
        name = w["name"] if w else short_name(names_cache.get(sym, sym))
        est, act = earn_fields(e)
        ev = {"d": d, "t": t, "sk": sk, "m": "us", "k": "earnings", "title": name, "tk": sym, "sub": sub,
              "w": w["name"] if w else None, "adaptive": bool(w and "adaptive" in w.get("groups", [])),
              "id": w["id"] if w else sym, "est": est}
        if act:
            ev["act"] = act
        if late:
            ev["late"] = True
        per_day[d].append(ev)
    earn_cache = state.get("earn", {}) if isinstance(state.get("earn"), dict) else {}
    try:
        earn_cache = earn_details([e for lst in per_day.values() for e in lst], earn_cache)
    except Exception as ex:
        log(f"Earnings-Details übersprungen: {ex}")

    cal = trading_calendar()
    try:
        makro = makro_events()
    except Exception as ex:  # der Kalender ist eine Ergänzung, das Briefing läuft auch ohne
        log(f"Wirtschaftskalender übersprungen: {ex}")
        makro = []
    events = [e for lst in per_day.values() for e in lst] + trading_events(cal) + makro

    # 7) Ausgabe
    exch_days = {cid: {iso: v for iso, v in cal[cid].items() if v["status"] in ("closed", "early")} for cid in cal}
    out = {
        "generated": NOW.isoformat(timespec="seconds"),
        "days": [d.isoformat() for d in DAYS],
        "events": events,
        "calendar": {cid: {d.isoformat(): cal[cid].get(d.isoformat(), {"status": "weekend"}) for d in DAYS} for cid in cal},
        "overrides": exch_days,
        "ahead": holidays_ahead(cal),
        "news": news,
        "watchlist": {
            "groups": cfg["groups"],
            "fixed": [{"id": i["id"], "name": i["name"], "market": i["market"], "groups": i["groups"]} for i in fixed],
            "adaptive": [{"id": a["id"], "name": a["name"], "market": a["market"], "reason": a["reason"]} for a in adaptive],
        },
        "log": log_lines,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Zustand für morgen (adaptive Punkte zerfallen jeden Lauf um die Hälfte)
    keep_names = {s: names_cache[s] for s in list(names_cache)[-600:]}
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps({"updated": out["generated"], "scores": dict(sorted(scores.items(), key=lambda kv: -kv[1])[:200]),
                                 "adaptive": adaptive_syms, "names": keep_names, "earn": earn_cache, "mx": mx_cache}, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"Fertig: {len(events)} Termine, {len(news)} Schlagzeilen, adaptive Watchlist: {', '.join(adaptive_syms) or '-'}")
    if not FH_KEY:
        sys.exit(1)


if __name__ == "__main__":
    main()
