"""Kurse, Kursverlauf, Analystendaten, Aktualität, Volatilität und Korrelationen für die Watchlist.

Zwei Modi:
  python scripts/build_kurse.py --basis   Tagesverlauf (2 Jahre), Analystendaten, Volatilität, Korrelationen
                                          -> site/kurse-basis.json  (morgens und mittags)
  python scripts/build_kurse.py           aktuelle Kurse, Intraday-Verlauf, Aktualität -> site/kurse.json
                                          (alle 15 Minuten)
Datenquelle: Yahoo Finance über das Paket yfinance (ohne Key).
"""
import json
import math
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "watchlist.json"
SITE = ROOT / "site"
BASIS = SITE / "kurse-basis.json"
KURSE = SITE / "kurse.json"
KORR = SITE / "korrelation.json"
TERMINE = SITE / "termine.json"
# Zeiträume für die Korrelation: (Schlüssel, Jahre, Mindestzahl gemeinsamer Wochen)
KORR_PERIODS = [("1j", 1, 40), ("3j", 3, 104), ("10j", 10, 156), ("max", 30, 156)]
DATA = SITE / "data.json"
NOW = datetime.now(timezone.utc)

SECTOR_DE = {
    "Technology": "Technologie", "Healthcare": "Gesundheit", "Financial Services": "Finanzen", "Consumer Cyclical": "Konsum",
    "Consumer Defensive": "Konsum", "Industrials": "Industrie", "Energy": "Energie & Material", "Basic Materials": "Energie & Material",
    "Communication Services": "Kommunikation", "Real Estate": "Immobilien", "Utilities": "Versorger",
}
INDUSTRY_DE = [
    ("Semiconductor", "Halbleiter"), ("Software", "Software & IT-Dienste"), ("Information Technology", "Software & IT-Dienste"),
    ("Internet", "Internet & E-Commerce"), ("Biotech", "Biotech"), ("Drug", "Pharma"), ("Medical", "Medizintechnik"),
    ("Health", "Gesundheitsdienste"), ("Bank", "Banken"), ("Insurance", "Versicherungen"), ("Credit", "Zahlungen"),
    ("Asset Management", "Vermögensverwaltung & Holdings"), ("Capital Markets", "Vermögensverwaltung & Holdings"),
    ("Retail", "Handel"), ("Restaurant", "Restaurants"), ("Auto", "Auto"), ("Apparel", "Luxus & Mode"), ("Luxury", "Luxus & Mode"),
    ("Food", "Lebensmittel & Haushalt"), ("Beverage", "Lebensmittel & Haushalt"), ("Household", "Lebensmittel & Haushalt"),
    ("Tobacco", "Tabak"), ("Oil", "Öl & Gas"), ("Gas", "Öl & Gas"), ("Solar", "Erneuerbare Energie"), ("Mining", "Bergbau"),
    ("Gold", "Bergbau"), ("Chemical", "Chemie"), ("Aerospace", "Luft- & Raumfahrt"), ("Machinery", "Maschinen & Elektrotechnik"),
    ("Electrical", "Maschinen & Elektrotechnik"), ("Building", "Bau & Baustoffe"), ("Construction", "Bau & Baustoffe"),
    ("Homebuild", "Bau & Baustoffe"), ("Freight", "Logistik"), ("Logistics", "Logistik"), ("Airline", "Luft- & Raumfahrt"),
    ("Telecom", "Telekom"), ("Entertainment", "Medien & Gaming"), ("Media", "Medien & Gaming"), ("Gaming", "Medien & Gaming"),
    ("Electronic", "Hardware & Elektronik"), ("Computer Hardware", "Hardware & Elektronik"), ("Communication Equipment", "Hardware & Elektronik"),
]


def log(msg):
    print(msg, flush=True)


def rnd(x):
    """Etwa 5 gültige Stellen, reicht für Aktien und Devisen."""
    if x is None or not math.isfinite(x):
        return None
    if x == 0:
        return 0.0
    return round(float(x), max(0, 4 - int(math.floor(math.log10(abs(x))))))


def load_json(p):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


# ---------------------------------------------------------------- Universum
# Yahoo führt manche Coins unter einem Kürzel mit Nummer
CRYPTO_YQ = {"HYPE": "HYPE32196-USD", "SUI": "SUI20947-USD", "TON": "TON11419-USD", "UNI": "UNI7083-USD"}


def universe(cfg, data):
    items = []
    for it in cfg["items"]:
        if it.get("yq"):
            items.append({"id": it["id"], "yq": it["yq"], "name": it["name"], "cls": "stock", "region": it["market"],
                          "sector": it["sector"], "sub": it["sub"], "tags": [g for g in it["groups"] if g in ("ai", "chips")],
                          "news": it["name"], "yq_alt": it.get("yq_alt", []), "short": it.get("short")})
    fixed_ids = {i["id"] for i in items}
    wl = (data or {}).get("watchlist", {})
    crypto = [i for i in wl.get("fixed", []) if "crypto3" in i.get("groups", [])] or \
             [i for i in cfg["items"] if "crypto3" in i.get("groups", [])]
    for c in crypto:
        items.append({"id": c["id"], "yq": CRYPTO_YQ.get(c["id"], f"{c['id']}-USD"), "name": c["name"], "cls": "crypto", "region": None,
                      "sector": "Krypto", "sub": "Kryptowährungen", "tags": [], "news": c["name"]})
    for x in cfg.get("quotes_extra", []):
        items.append({"id": x["id"], "yq": x["yq"], "name": x["name"], "cls": x["cls"], "region": None,
                      "sector": "Forex" if x["cls"] == "fx" else "Rohstoffe", "sub": x["sub"], "tags": [], "news": x["news"],
                      "short": x.get("short")})
    for a in wl.get("adaptive", []):
        if a["id"] in fixed_ids:
            continue
        items.append({"id": a["id"], "yq": a["id"].replace(".", "-"), "name": a["name"], "cls": "stock", "region": "us",
                      "sector": None, "sub": None, "tags": ["adaptive"], "news": a["name"], "reason": a.get("reason")})
    return items


def download(symbols, retry=True, **kw):
    import yfinance as yf
    frames = {}
    threads = retry  # Nachladen läuft ohne Threads, damit sich der Yahoo-Cache nicht sperrt
    for i in range(0, len(symbols), 60):
        chunk = symbols[i:i + 60]
        for attempt in range(3):
            try:
                df = yf.download(chunk, group_by="ticker", auto_adjust=True, threads=threads, progress=False, **kw)
                break
            except Exception as e:  # Netz oder Rate-Limit
                log(f"Download-Fehler ({attempt + 1}/3): {e}")
                df = None
                time.sleep(10 * (attempt + 1))
        if df is None or df.empty:
            continue
        for s in chunk:
            try:
                sub = df[s] if isinstance(df.columns, pd.MultiIndex) else df
                sub = sub.dropna(subset=["Close"])
                if not sub.empty:
                    frames[s] = sub
            except KeyError:
                pass
        time.sleep(1)
    missing = [s for s in symbols if s not in frames]
    if retry and missing:
        time.sleep(5)
        frames.update(download(missing, retry=False, **kw))
        log(f"Nachgeladen: {len([s for s in missing if s in frames])} von {len(missing)}")
    return frames


def fill_alternates(items, frames, **kw):
    """Probiert für fehlende Titel die Ersatz-Kürzel aus der Konfiguration (z. B. andere Börse oder ADR)."""
    for it in items:
        if it["yq"] in frames:
            continue
        for alt in it.get("yq_alt") or []:
            got = download([alt], **kw)
            if alt in got:
                log(f"{it['yq']} nicht gefunden, nehme {alt}")
                frames[alt] = got[alt]
                it["yq"] = alt
                break


def week_start(idx):
    """Montag der Handelswoche nach lokalem Börsendatum. Über UTC würden Zürich und Asien (Montag 00:00 Ortszeit
    ist in UTC noch Sonntag) eine Woche früher einsortiert als New York."""
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    idx = idx.normalize()
    return idx - pd.to_timedelta(idx.day_of_week, unit="D")


def to_utc_index(df):
    idx = df.index
    if idx.tz is None:
        idx = idx.tz_localize("UTC")
    else:
        idx = idx.tz_convert("UTC")
    out = df.copy()
    out.index = idx
    return out


# ---------------------------------------------------------------- Basis
def rec_de(key):
    return {"strong_buy": "Stark kaufen", "buy": "Kaufen", "hold": "Halten", "underperform": "Verkaufen",
            "sell": "Stark verkaufen", "strong_sell": "Stark verkaufen"}.get((key or "").lower())


def industry_de(ind):
    for k, v in INDUSTRY_DE:
        if k.lower() in (ind or "").lower():
            return v
    return ind or "Sonstige"


def num(v, mult=1.0, nd=1, lo=None, hi=None):
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
        return None
    v = v * mult
    if (lo is not None and v < lo) or (hi is not None and v > hi):
        return None
    return round(v, nd)


def kennzahlen(info):
    """Bewertung, Dividende, Wachstum, Rentabilität und Verschuldung aus Yahoo, in Prozent wo sinnvoll."""
    p = info.get("currentPrice") or info.get("regularMarketPrice")
    dy = None
    if isinstance(info.get("dividendRate"), (int, float)) and p:
        dy = num(info["dividendRate"] / p, 100, 2, 0, 25)
    if dy is None:
        dy = num(info.get("trailingAnnualDividendYield"), 100, 2, 0, 25)
    kz = {"pe": num(info.get("trailingPE"), 1, 1, 0, 2000), "fpe": num(info.get("forwardPE"), 1, 1, 0, 2000),
          "pb": num(info.get("priceToBook"), 1, 2, 0, 500), "ps": num(info.get("priceToSalesTrailing12Months"), 1, 2, 0, 500),
          "dy": dy, "pay": num(info.get("payoutRatio"), 100, 0, 0, 1000),
          "rg": num(info.get("revenueGrowth"), 100, 1, -100, 10000), "eg": num(info.get("earningsGrowth"), 100, 1, -1000, 10000),
          "gm": num(info.get("grossMargins"), 100, 1, -1000, 100), "om": num(info.get("operatingMargins"), 100, 1, -1000, 100),
          "pm": num(info.get("profitMargins"), 100, 1, -1000, 100), "roe": num(info.get("returnOnEquity"), 100, 1, -1000, 1000),
          "de": num(info.get("debtToEquity"), 0.01, 2, 0, 100), "beta": num(info.get("beta"), 1, 2, -5, 10),
          "eps": num(info.get("trailingEps"), 1, 2), "feps": num(info.get("forwardEps"), 1, 2),
          "mc": num(info.get("marketCap"), 1e-9, 2, 0), "fcur": info.get("financialCurrency")}
    kz.update(termine(info))
    kz = {k: v for k, v in kz.items() if v is not None}
    return kz if len(kz) > 2 else None


def _tag(ts, tz=None):
    """Unix-Zeit von Yahoo als Datum (JJJJ-MM-TT), in der Zeitzone der Börse falls bekannt."""
    if not isinstance(ts, (int, float)) or isinstance(ts, bool) or ts <= 0:
        return None
    try:
        if tz:
            from zoneinfo import ZoneInfo
            return datetime.fromtimestamp(ts, ZoneInfo(tz)).strftime("%Y-%m-%d")
    except Exception:
        pass
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")


def termine(info):
    """Nächste Quartalszahlen und Dividende aus Yahoo, auch für Titel ausserhalb der USA (Finnhub kennt nur US-Termine).
    ed = Zahlen (Datum an der Börse), edx = Datum nur geschätzt, exd = Ex-Datum, dvd = Zahltag,
    ldv = letzte Dividende pro Aktie, dvr = Dividende pro Jahr (beides in der Kurswährung)."""
    tz = info.get("exchangeTimezoneName")
    ed = info.get("earningsTimestampStart") or info.get("earningsTimestamp")
    out = {"ed": _tag(ed, tz), "edx": True if info.get("isEarningsDateEstimate") else None,
           # Ex- und Zahltage kommen als Mitternacht UTC, deshalb ohne Börsenzeitzone
           "exd": _tag(info.get("exDividendDate")), "dvd": _tag(info.get("dividendDate")),
           "ldv": num(info.get("lastDividendValue"), 1, 4, 0), "dvr": num(info.get("dividendRate"), 1, 4, 0)}
    return out


def analyst_info(items, prev):
    import yfinance as yf
    prev_an = {i["id"]: i for i in (prev or {}).get("items", [])}
    ok = 0
    for it in items:
        if it["cls"] != "stock":
            continue
        info = None
        for attempt in range(2):
            try:
                info = yf.Ticker(it["yq"]).info or {}
                break
            except Exception as e:
                log(f"Info-Fehler {it['yq']}: {e}")
                time.sleep(5)
        time.sleep(0.25)
        old = prev_an.get(it["id"], {})
        if not info or len(info) < 5:
            # alte Werte behalten, wenn Yahoo gerade nichts liefert
            for k in ("an", "cur", "sector", "sub"):
                if old.get(k) and not it.get(k):
                    it[k] = old[k]
            if old.get("an"):
                it["an"] = old["an"]
            if old.get("kz"):
                it["kz"] = old["kz"]
            continue
        ok += 1
        it["cur"] = info.get("currency") or old.get("cur")
        if not it.get("sector"):
            it["sector"] = SECTOR_DE.get(info.get("sector"), info.get("sector") or "Sonstige")
            it["sub"] = industry_de(info.get("industry"))
        if info.get("longName") and it.get("tags") == ["adaptive"]:
            it["name"] = it["name"] or info["longName"]
        n = info.get("numberOfAnalystOpinions") or 0
        an = {"rec": rec_de(info.get("recommendationKey")), "mean": info.get("recommendationMean"), "n": n,
              "tMean": info.get("targetMeanPrice"), "tHigh": info.get("targetHighPrice"), "tLow": info.get("targetLowPrice"),
              "tCur": info.get("financialCurrency") if info.get("financialCurrency") == info.get("currency") else info.get("currency")}
        it["an"] = an if (n or an["tMean"]) else None
        it["kz"] = kennzahlen(info) or old.get("kz")
    log(f"Analystendaten: {ok} von {sum(1 for i in items if i['cls'] == 'stock')}")


def rsi(closes, n=14):
    d = np.diff(closes[-(n * 6):])
    if len(d) < n + 1:
        return None
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    au, ad = up[:n].mean(), dn[:n].mean()
    for u, w in zip(up[n:], dn[n:]):
        au, ad = (au * (n - 1) + u) / n, (ad * (n - 1) + w) / n
    return 100.0 if ad == 0 else 100 - 100 / (1 + au / ad)


def trend(closes):
    if len(closes) < 60:
        return None
    p = closes[-1]
    ma50 = float(np.mean(closes[-50:]))
    ma200 = float(np.mean(closes[-200:])) if len(closes) >= 200 else None
    r = rsi(closes)
    if ma200 is not None and p > ma50 > ma200:
        label = "Aufwärts"
    elif ma200 is not None and p < ma50 < ma200:
        label = "Abwärts"
    elif ma200 is None:
        label = "Aufwärts" if p > ma50 else "Abwärts"
    else:
        label = "Seitwärts"
    return {"label": label, "ma50": rnd(ma50), "ma200": rnd(ma200), "rsi": round(r) if r is not None else None,
            "above50": bool(p > ma50), "above200": bool(ma200 is not None and p > ma200)}


def clusters_from_corr(C, cut=0.5, min_size=3):
    """Average-Linkage auf Distanz 1 - Korrelation, Schnitt bei Korrelation >= cut."""
    n = C.shape[0]
    groups = [[i] for i in range(n)]
    D = 1 - np.nan_to_num(C, nan=0.0)
    np.fill_diagonal(D, np.inf)
    active = list(range(n))
    dist = {(i, j): D[i, j] for i in range(n) for j in range(i + 1, n)}
    while len(active) > 1:
        best, pair = np.inf, None
        for a_i, a in enumerate(active):
            for b in active[a_i + 1:]:
                d = dist[(a, b)] if a < b else dist[(b, a)]
                if d < best:
                    best, pair = d, (a, b)
        if best > 1 - cut:
            break
        a, b = pair
        na, nb = len(groups[a]), len(groups[b])
        for c in active:
            if c in (a, b):
                continue
            da = dist[(min(a, c), max(a, c))]
            db = dist[(min(b, c), max(b, c))]
            dist[(min(a, c), max(a, c))] = (da * na + db * nb) / (na + nb)
        groups[a] += groups[b]
        groups[b] = []
        active.remove(b)
    labels = [-1] * n
    big = sorted([g for g in groups if len(g) >= min_size], key=len, reverse=True)
    for k, g in enumerate(big):
        for i in g:
            labels[i] = k
    return labels, len(big)


REGION_DE = {"us": "USA", "ch": "Schweiz", "asia": "Asien"}


def cluster_names(k, labels, ids, by_id):
    raw, regions = [], []
    for c in range(k):
        members = [by_id[ids[j]] for j in range(len(ids)) if labels[j] == c]
        subs = pd.Series([m["sub"] or m["sector"] or "Sonstige" for m in members]).value_counts()
        top = subs.index[0]
        raw.append(top if subs.iloc[0] >= len(members) / 2 else f"{top} & Co.")
        reg = pd.Series([m.get("region") or "" for m in members]).value_counts()
        regions.append(REGION_DE.get(reg.index[0]) if reg.iloc[0] >= len(members) * 0.6 and reg.index[0] else None)
    names = []
    for c, n in enumerate(raw):
        if raw.count(n) > 1 and regions[c]:
            n = f"{n} ({regions[c]})"
        names.append(n)
    for c, n in enumerate(names):  # falls immer noch doppelt: durchnummerieren
        if names.count(n) > 1:
            same = [i for i, x in enumerate(names) if x == n]
            for num, i in enumerate(same, 1):
                names[i] = f"{n} {num}"
    return names


def build_basis():
    cfg = load_json(CONFIG)
    data = load_json(DATA)
    prev = load_json(BASIS)
    items = universe(cfg, data)
    syms = [i["yq"] for i in items]
    frames = download(syms, period="2y", interval="1d")
    fill_alternates(items, frames, period="2y", interval="1d")
    syms = [i["yq"] for i in items]
    log(f"Tagesverlauf: {len(frames)} von {len(syms)} Titeln")
    if len(frames) < len(syms) * 0.5 and prev:
        log("Zu wenige Kurse von Yahoo, die alte Basis bleibt bestehen.")
        return
    analyst_info(items, prev)

    for it in items:
        df = frames.get(it["yq"])
        if df is None:
            continue
        df = to_utc_index(df)
        s = df["Close"].astype(float)
        s = s[s > 0]
        one_year = s[s.index >= (NOW - timedelta(days=372))]
        days0 = int(one_year.index[0].timestamp() // 86400) if len(one_year) else 0
        it["daily"] = {"d0": days0, "t": [int(ts.timestamp() // 86400) - days0 for ts in one_year.index],
                       "c": [rnd(v) for v in one_year.values]}
        arr = s.values
        lr = np.diff(np.log(arr))
        ann = math.sqrt(365 if it["cls"] == "crypto" else 252)
        it["vol30"] = round(float(np.std(lr[-30:], ddof=1) * ann * 100), 1) if len(lr) >= 20 else None
        it["dvol"] = float(np.std(lr[-60:], ddof=1)) if len(lr) >= 20 else None
        it["trend"] = trend(arr)

    # Volatilitäts-Rang 0–100 innerhalb der Watchlist
    vols = sorted(i["vol30"] for i in items if i.get("vol30") is not None)
    for it in items:
        v = it.get("vol30")
        if v is not None and len(vols) > 1:
            below = sum(1 for x in vols if x < v)
            it["volRank"] = round(100 * below / (len(vols) - 1))

    # Korrelation der Wochenrenditen. Wochen gleichen die unterschiedlichen Handelszeiten der Börsen aus.
    # Möglichst lange Historie: bis zu 30 Jahre Wochenkurse, ausgewertet in mehreren Zeiträumen.
    weekly = download(syms, period="max", interval="1wk")
    log(f"Wochenverlauf: {len(weekly)} von {len(syms)} Titeln")
    by_id = {i["id"]: i for i in items}
    W = {}
    for it in items:
        w = weekly.get(it["yq"])
        if w is None:
            continue
        w = w["Close"].astype(float)
        w = w[w > 0]
        w.index = week_start(w.index)  # Wochenbeginn, für alle Börsen gleich
        w = w[~w.index.duplicated(keep="last")]
        if len(w) >= 45:
            W[it["id"]] = w
            it["since"] = w.index[0].strftime("%Y")
    Wdf = pd.DataFrame(W).sort_index()
    Rall = np.log(Wdf).diff()
    korr = {"generated": NOW.isoformat(timespec="seconds"), "periods": {}}
    for key, years, minp in KORR_PERIODS:
        R = Rall[Rall.index >= (NOW - timedelta(days=int(365.25 * years))).replace(tzinfo=None)]
        counts = R.notna().sum()
        ids = [c for c in R.columns if counts[c] >= minp]
        if len(ids) < 5:
            continue
        Rk = R[ids]
        C = Rk.corr(min_periods=minp).values
        wsd = Rk.std().values
        labels, k = clusters_from_corr(C, cut=0.5)
        names = cluster_names(k, labels, ids, by_id)
        first = Rk.dropna(how="all").index
        korr["periods"][key] = {
            "ids": ids, "m": [[None if not math.isfinite(x) else int(round(x * 100)) for x in row] for row in C],
            "wsd": [round(float(x), 5) if math.isfinite(x) else None for x in wsd],
            "n": [int(counts[c]) for c in ids], "from": first[0].strftime("%Y-%m") if len(first) else None,
            "cluster": labels, "clusterNames": names,
        }
        log(f"Korrelation {key}: {len(ids)} Titel, bis zu {int(counts[ids].max())} Wochen ab {korr['periods'][key]['from']}, {k} Cluster: {names}")
    if korr["periods"]:
        KORR.write_text(json.dumps(korr, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    out_items = []
    for it in items:
        keep = {k: it.get(k) for k in ("id", "yq", "name", "cls", "region", "sector", "sub", "tags", "cur", "an", "vol30", "volRank",
                                         "dvol", "trend", "daily", "reason", "news", "since", "short", "kz")}
        if keep["sector"] is None:
            keep["sector"], keep["sub"] = "Sonstige", "Sonstige"
        if keep["dvol"] is not None:
            keep["dvol"] = round(keep["dvol"], 5)
        out_items.append(keep)
    write_termine(out_items)
    out = {"generated": NOW.isoformat(timespec="seconds"), "items": out_items}
    BASIS.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"Basis: {len(out_items)} Titel, {sum(1 for i in out_items if i.get('daily'))} mit Tagesverlauf")


def write_termine(items):
    """Kleine Datei fürs Briefing: Name, Währung, übliche Tagesschwankung und Termine je Titel der Watchlist.
    So muss die Startseite für den Portfolio-Block nicht die grosse kurse-basis.json laden."""
    out = {}
    for it in items:
        r = {"n": it.get("name"), "s": it.get("short"), "c": it.get("cls"), "k": it.get("cur"), "sec": it.get("sector"),
             "m": it.get("region"), "dv": round(it["dvol"], 4) if it.get("dvol") else None}
        for k in ("ed", "edx", "exd", "dvd", "ldv", "dvr"):
            r[k] = (it.get("kz") or {}).get(k)
        out[it["id"]] = {k: v for k, v in r.items() if v is not None}
    TERMINE.write_text(json.dumps({"generated": NOW.isoformat(timespec="seconds"), "items": out}, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8")
    log(f"Termine: {sum(1 for r in out.values() if r.get('ed'))} mit Zahlen-Datum, {sum(1 for r in out.values() if r.get('exd'))} mit Ex-Datum")


# ---------------------------------------------------------------- Kurse
def topicality(it, chg, news_count, earn_soon):
    news = min(100.0, 25 * math.log2(1 + news_count))
    dvol = it.get("dvol") or 0.02
    move = min(100.0, abs(chg or 0) / 100 / dvol * 33) if chg is not None else 0.0
    score = 0.6 * news + 0.4 * move + (15 if earn_soon else 0)
    return min(100, round(score)), {"news": news_count, "move": round(move), "earn": bool(earn_soon)}


def build_quotes():
    basis = load_json(BASIS)
    if not basis:
        log("Keine Basisdaten vorhanden, berechne sie zuerst.")
        build_basis()
        basis = load_json(BASIS)
        if not basis:
            log("Basis fehlt weiterhin, keine Kurse geschrieben.")
            return
    data = load_json(DATA) or {}
    items = basis["items"]
    syms = [i["yq"] for i in items]
    intraday = download(syms, period="5d", interval="15m")
    daily = download(syms, period="7d", interval="1d")
    log(f"Kurse: intraday {len(intraday)}, täglich {len(daily)} von {len(syms)}")
    prev = load_json(KURSE) or {}
    if len(daily) < len(syms) * 0.3 and prev.get("items"):
        log("Yahoo liefert gerade kaum Kurse, die letzten Kurse bleiben stehen.")
        return

    cutoff = NOW.timestamp() - 24 * 3600
    news_by_name = {}
    for n in data.get("news", []):
        if n.get("w") and n.get("t", 0) >= cutoff:
            news_by_name[n["w"]] = news_by_name.get(n["w"], 0) + 1
    today = NOW.date()
    earn = {e.get("tk") for e in data.get("events", []) if e.get("k") == "earnings" and
            (datetime.fromisoformat(e["d"]).date() - today).days <= 2}

    out = {}
    for it in items:
        q = {}
        d = daily.get(it["yq"])
        if d is not None and len(d) >= 1:
            d = to_utc_index(d)
            c = d["Close"].astype(float).values
            q["p"] = rnd(c[-1])
            if len(c) >= 2 and c[-2] > 0:
                q["prev"] = rnd(c[-2])
                q["c"] = round((c[-1] / c[-2] - 1) * 100, 2)
        m = intraday.get(it["yq"])
        if m is not None and len(m):
            m = to_utc_index(m)
            ts = np.array([int(x.timestamp()) for x in m.index])
            cl = m["Close"].astype(float).values
            q["t"] = int(ts[-1])
            if "p" not in q:
                q["p"] = rnd(cl[-1])
            win = 24 if it["cls"] != "stock" else 18
            sel = ts >= ts[-1] - win * 3600
            sp = cl[sel]
            if len(sp) > 40:
                idx = np.linspace(0, len(sp) - 1, 40).round().astype(int)
                sp = sp[idx]
            q["spark"] = [rnd(v) for v in sp]
            t0 = int(ts[0] // 60)
            q["i"] = {"t0": t0, "t": [int(x // 60) - t0 for x in ts], "c": [rnd(v) for v in cl]}
            # Intraday-Preis ist aktueller als die Tageskerze
            q["p"] = rnd(cl[-1])
            if q.get("prev"):
                q["c"] = round((cl[-1] / q["prev"] - 1) * 100, 2)
        if not q and prev.get("items", {}).get(it["id"]):
            q = prev["items"][it["id"]]
            q["stale"] = True
        n_news = news_by_name.get(it.get("news") or it["name"], 0)
        q["top"], q["topParts"] = topicality(it, q.get("c"), n_news, it["id"] in earn)
        out[it["id"]] = q
    res = {"generated": NOW.isoformat(timespec="seconds"), "items": out}
    KURSE.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_p = sum(1 for v in out.values() if v.get("p") is not None)
    hot = sorted(((v["top"], k) for k, v in out.items()), reverse=True)[:5]
    log(f"Kurse geschrieben: {with_p} von {len(out)} mit Preis. Am aktuellsten: {hot}")


if __name__ == "__main__":
    SITE.mkdir(exist_ok=True)
    if "--basis" in sys.argv:
        build_basis()
    else:
        build_quotes()
