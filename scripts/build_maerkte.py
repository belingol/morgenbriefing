"""Märkte: Indizes, Handelsvolumen, Performance, Handelszeiten und Termine der Grossen -> site/maerkte.json

  python scripts/build_maerkte.py            schnell: Kurse, Tages- und Wochenvolumen, Handelszeiten (alle 15 Minuten)
  python scripts/build_maerkte.py --profil   zusätzlich das Volumenprofil nach Uhrzeit aus 30-Minuten-Balken
                                             der letzten 60 Tage (morgens und mittags)
Ohne --profil bleibt das Profil aus der letzten site/maerkte.json stehen. Fehlt ein Markt bei Yahoo,
bleiben seine alten Daten stehen. Das Skript schreibt immer, was es hat, und endet mit Code 0.
Datenquelle: Yahoo Finance über das Paket yfinance (ohne Key).
"""
import json
import math
import sys
import time
import traceback
from datetime import date, datetime, timedelta, timezone
from datetime import time as dtime
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
OUT = SITE / "maerkte.json"
KURSE = SITE / "kurse.json"
BASIS = SITE / "kurse-basis.json"
ZRH = ZoneInfo("Europe/Zurich")
NOW = datetime.now(timezone.utc)

US = dict(region="USA", cal="XNYS", tz="America/New_York", hours=("09:30", "16:00"), cur="USD", breadth="us")
# vol: Volumenquellen in dieser Reihenfolge (Index, an der Heimbörse gehandelter ETF, US-ETF).
# prof: Quellen für das Profil nach Uhrzeit. US-ETFs auf ausländische Märkte fehlen dort absichtlich,
# weil sie zu US-Zeiten handeln und das Profil der Heimbörse verfälschen würden.
MARKETS = [
    dict(US, id="spx", name="S&P 500", yq="^GSPC", vol=["^GSPC", "SPY"], prof=["^GSPC", "SPY"],
         info="Die 500 grössten US-Firmen, nach Börsenwert gewichtet. Der wichtigste Aktienindex der Welt."),
    dict(US, id="ndx", name="Nasdaq 100", yq="^NDX", vol=["^NDX", "QQQ"], prof=["^NDX", "QQQ"],
         info="Die 100 grössten Nicht-Finanzfirmen an der Nasdaq, stark von Technologie geprägt."),
    dict(US, id="dji", name="Dow Jones", yq="^DJI", vol=["^DJI", "DIA"], prof=["^DJI", "DIA"],
         info="30 US-Schwergewichte, nach Kurs statt Börsenwert gewichtet. Der älteste Index."),
    dict(US, id="rut", name="Russell 2000", yq="^RUT", vol=["^RUT", "IWM"], prof=["^RUT", "IWM"],
         info="2000 kleinere US-Firmen. Zeigt, wie es der breiten US-Wirtschaft geht."),
    dict(id="smi", name="SMI", yq="^SSMI", region="Schweiz", cal="XSWX", tz="Europe/Zurich", hours=("09:00", "17:30"),
         cur="CHF", breadth="ch", vol=["^SSMI", "CSSMI.SW", "EWL"], prof=["^SSMI", "CSSMI.SW"],
         info="Die 20 grössten Firmen der Schweizer Börse SIX, angeführt von Nestlé, Novartis und Roche."),
    dict(id="sx5e", name="Euro Stoxx 50", yq="^STOXX50E", region="Europa", cal="XETR", tz="Europe/Berlin",
         hours=("09:00", "17:30"), cur="EUR", vol=["^STOXX50E", "EXW1.DE", "FEZ"], prof=["^STOXX50E", "EXW1.DE"],
         info="Die 50 grössten Firmen der Eurozone, zum Beispiel ASML, SAP und LVMH."),
    dict(id="dax", name="DAX", yq="^GDAXI", region="Europa", cal="XETR", tz="Europe/Berlin", hours=("09:00", "17:30"),
         cur="EUR", vol=["^GDAXI", "EXS1.DE", "EWG"], prof=["^GDAXI", "EXS1.DE"],
         info="Die 40 grössten deutschen Firmen. Ein Performance-Index: Dividenden sind eingerechnet."),
    dict(id="n225", name="Nikkei 225", yq="^N225", region="Asien", cal="XTKS", tz="Asia/Tokyo", hours=("09:00", "15:30"),
         brk=("11:30", "12:30"), cur="JPY", breadth="T", vol=["^N225", "1321.T", "EWJ"], prof=["^N225", "1321.T"],
         info="225 grosse japanische Firmen an der Börse Tokio, nach Kurs gewichtet."),
    dict(id="hsi", name="Hang Seng", yq="^HSI", region="Asien", cal="XHKG", tz="Asia/Hong_Kong", hours=("09:30", "16:00"),
         brk=("12:00", "13:00"), cur="HKD", breadth="HK", vol=["^HSI", "2800.HK"], prof=["^HSI", "2800.HK"],
         info="Die grössten Firmen in Hongkong, viele davon chinesische Konzerne wie Tencent und Alibaba."),
    dict(id="sse", name="Shanghai Composite", yq="000001.SS", region="Asien", cal="XSHG", tz="Asia/Shanghai",
         hours=("09:30", "15:00"), brk=("11:30", "13:00"), cur="CNY", breadth="CN", vol=["000001.SS", "510300.SS", "ASHR"],
         prof=["000001.SS", "510300.SS"], info="Alle Aktien der Börse Shanghai. Vor allem chinesische Privatanleger handeln hier."),
    dict(id="kospi", name="KOSPI", yq="^KS11", region="Asien", cal="XKRX", tz="Asia/Seoul", hours=("09:00", "15:30"),
         cur="KRW", breadth="KS", vol=["^KS11", "069500.KS", "EWY"], prof=["^KS11", "069500.KS"],
         info="Die Börse Südkorea, geprägt von Samsung und SK Hynix (Speicherchips)."),
    dict(id="twii", name="Taiex", yq="^TWII", region="Asien", cal="XTAI", tz="Asia/Taipei", hours=("09:00", "13:30"),
         cur="TWD", breadth="TW", vol=["^TWII", "0050.TW", "EWT"], prof=["^TWII", "0050.TW"],
         info="Die Börse Taiwan. TSMC allein macht rund ein Drittel des Index aus."),
    dict(id="nifty", name="Nifty 50", yq="^NSEI", region="Asien", cal="XBOM", tz="Asia/Kolkata", hours=("09:15", "15:30"),
         cur="INR", breadth="NS", vol=["^NSEI", "NIFTYBEES.NS", "INDA"], prof=["^NSEI", "NIFTYBEES.NS"],
         info="Die 50 grössten Firmen Indiens an der Börse NSE."),
    dict(id="btc", name="Bitcoin", yq="BTC-USD", region="Krypto", cal=None, tz="UTC", hours=None, cur="USD", breadth="crypto",
         vol=["BTC-USD"], prof=["BTC-USD"], cls="crypto", unit="USD",
         info="Die grösste Kryptowährung. Wird rund um die Uhr gehandelt, auch am Wochenende. Volumen in US-Dollar."),
    dict(US, id="vix", name="VIX", yq="^VIX", hours=("09:30", "16:15"), cur="", breadth=None, vol=[], prof=[], kind="vix",
         info="Das «Angstbarometer»: die Schwankung, die Optionshändler für den S&P 500 in den nächsten 30 Tagen erwarten. "
              "Unter 15 ruhig, über 20 nervös, über 30 Angst."),
]

# Fed-Zinsentscheide (zweiter Sitzungstag, Entscheid um 14:00 New Yorker Zeit). Nur der offiziell
# veröffentlichte Kalender 2026; spätere Jahre erst eintragen, wenn die Fed sie bestätigt hat.
FOMC = ["2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"]


def log(msg):
    print(msg, flush=True)


def rnd(x, sig=5):
    if x is None:
        return None
    try:
        x = float(x)
    except Exception:
        return None
    if not math.isfinite(x):
        return None
    if x == 0:
        return 0.0
    return round(x, max(0, sig - 1 - int(math.floor(math.log10(abs(x))))))


def pct(a, b):
    try:
        if a is None or b is None or not b or not math.isfinite(a) or not math.isfinite(b):
            return None
        return round((a / b - 1) * 100, 2) + 0.0
    except Exception:
        return None


def load_json(p):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def download(symbols, retry=True, **kw):
    """Wie in build_kurse.py: gebündelt, mit Threads, drei Versuche, fehlende einzeln nachladen."""
    import yfinance as yf
    frames = {}
    symbols = list(dict.fromkeys(s for s in symbols if s))
    if not symbols:
        return frames
    df = None
    for attempt in range(3):
        try:
            df = yf.download(symbols, group_by="ticker", auto_adjust=True, threads=retry, progress=False, **kw)
            break
        except Exception as e:
            log(f"Download-Fehler ({attempt + 1}/3): {e}")
            df = None
            time.sleep(5 * (attempt + 1))
    if df is not None and not df.empty:
        for s in symbols:
            try:
                sub = df[s] if isinstance(df.columns, pd.MultiIndex) else df
                sub = sub.dropna(subset=["Close"])
                if not sub.empty:
                    frames[s] = sub
            except KeyError:
                pass
    missing = [s for s in symbols if s not in frames]
    if retry and missing:
        time.sleep(3)
        frames.update(download(missing, retry=False, **kw))
        log(f"Nachgeladen: {len([s for s in missing if s in frames])} von {len(missing)}")
    return frames


def to_utc(df):
    out = df.copy()
    idx = out.index
    out.index = idx.tz_localize("UTC") if idx.tz is None else idx.tz_convert("UTC")
    return out


def daily_dates(df):
    """Tagesbalken mit Datum der Heimbörse (yfinance liefert Tageskurse ohne Zeitzone)."""
    out = df.copy()
    idx = out.index
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    out.index = pd.DatetimeIndex(idx).normalize()
    return out[~out.index.duplicated(keep="last")]


def vol_ok(df, n=10, need=7):
    if df is None or "Volume" not in df:
        return False
    v = df["Volume"].astype(float).fillna(0).values[-n:]
    return int((v > 0).sum()) >= min(need, len(v)) and len(v) >= 3


# ---------------------------------------------------------------- Handelszeiten
_CALS = {}


def make_cal(code, today):
    """Börsenkalender um heute herum. Manche Kalender kennen Feiertage nur bis Jahresende."""
    import exchange_calendars as xcals
    err = None
    for end in (today + timedelta(days=30), date(today.year, 12, 31)):
        try:
            return xcals.get_calendar(code, start=(today - timedelta(days=20)).isoformat(), end=end.isoformat())
        except Exception as e:
            err = e
    raise err


def sessions(m, today):
    """Handelssitzungen der nächsten Tage in UTC-Sekunden: [Öffnung, Schluss, Pause von, Pause bis]."""
    if not m.get("cal"):
        return None
    out = []
    try:
        import exchange_calendars as xcals
        code = m["cal"]
        if code not in _CALS:
            _CALS[code] = make_cal(code, today)
        cal = _CALS[code]
        for s in cal.sessions[(cal.sessions >= pd.Timestamp(today - timedelta(days=1))) & (cal.sessions <= pd.Timestamp(today + timedelta(days=9)))]:
            o, c = cal.session_open(s), cal.session_close(s)
            bs, be = cal.session_break_start(s), cal.session_break_end(s)
            row = [int(o.timestamp()), int(c.timestamp())]
            if not pd.isna(bs) and not pd.isna(be):
                row += [int(bs.timestamp()), int(be.timestamp())]
            out.append(row)
        if m.get("kind") == "vix" and m.get("hours"):  # VIX: bis 16:15 New Yorker Zeit
            tz = ZoneInfo(m["tz"])
            out = [[r[0], int(datetime.combine(datetime.fromtimestamp(r[1], tz).date(), dtime(16, 15), tz).timestamp())] for r in out]
        if out:
            return out
    except Exception as e:
        log(f"Börsenkalender {m.get('cal')} nicht verfügbar ({e}), nehme feste Zeiten")
    tz = ZoneInfo(m["tz"])

    def at(d, hm):
        h, mi = map(int, hm.split(":"))
        return int(datetime.combine(d, dtime(h, mi), tz).timestamp())
    for k in range(-1, 10):
        d = today + timedelta(days=k)
        if d.weekday() >= 5:
            continue
        row = [at(d, m["hours"][0]), at(d, m["hours"][1])]
        if m.get("brk"):
            row += [at(d, m["brk"][0]), at(d, m["brk"][1])]
        out.append(row)
    return out


def is_open(sess, ts):
    for r in sess or []:
        if r[0] <= ts < r[1] and not (len(r) == 4 and r[2] <= ts < r[3]):
            return True
    return False


# ---------------------------------------------------------------- Kurse und Performance
def close_on_or_before(s, d):
    sub = s[s.index <= pd.Timestamp(d)]
    return float(sub.iloc[-1]) if len(sub) else None


def perf_block(m, d, intra, local_today, prev_m):
    """Kurs, Tagesveränderung, Performance, Trend, 52-Wochen-Spanne und Jahresverlauf."""
    d = daily_dates(d)
    c = d["Close"].astype(float)
    c = c[c > 0]
    if len(c) < 2:
        return {}
    res = {}
    p, prev = float(c.iloc[-1]), float(c.iloc[-2])
    last_day = c.index[-1].date()
    t_last, newday = None, False
    if intra is not None and len(intra):
        iu = to_utc(intra)
        icl = iu["Close"].astype(float)
        icl = icl[icl > 0]
        if len(icl):
            it_day = icl.index[-1].tz_convert(m["tz"]).date()
            t_last = int(icl.index[-1].timestamp())
            if it_day > last_day:
                prev, p, newday = float(c.iloc[-1]), float(icl.iloc[-1]), True
            elif it_day == last_day:
                p = float(icl.iloc[-1])
            ts = np.array([int(x.timestamp()) for x in icl.index])
            vals = icl.values
            win = 24 if m.get("cls") == "crypto" else 18
            sel = ts >= ts[-1] - win * 3600
            sp = vals[sel]
            if len(sp) > 48:
                sp = sp[np.linspace(0, len(sp) - 1, 48).round().astype(int)]
            res["spark"] = [rnd(v) for v in sp]
            t0 = int(ts[0] // 60)
            res["i"] = {"t0": t0, "t": [int(x // 60) - t0 for x in ts], "c": [rnd(v) for v in vals]}
    res.update(p=rnd(p), prev=rnd(prev), c=pct(p, prev), t=t_last or int(datetime.combine(last_day, dtime(22, 0), ZRH).timestamp()))
    ref = c.index[-1]
    res["perf"] = {
        "1T": pct(p, prev),
        "1W": pct(p, close_on_or_before(c, ref - pd.Timedelta(days=7))),
        "1M": pct(p, close_on_or_before(c, ref - pd.DateOffset(months=1))),
        "YTD": pct(p, close_on_or_before(c, pd.Timestamp(date(local_today.year, 1, 1)) - pd.Timedelta(days=1))),
        "1J": pct(p, close_on_or_before(c, ref - pd.DateOffset(years=1))),
    }
    arr = np.append(c.values if newday else c.values[:-1], p)
    if len(arr) >= 50:
        ma50 = float(np.mean(arr[-50:]))
        ma200 = float(np.mean(arr[-200:])) if len(arr) >= 200 else None
        if ma200 is not None and p > ma50 > ma200:
            label = "Aufwärts"
        elif ma200 is not None and p < ma50 < ma200:
            label = "Abwärts"
        elif ma200 is None:
            label = "Aufwärts" if p > ma50 else "Abwärts"
        else:
            label = "Seitwärts"
        res["trend"] = {"label": label, "ma50": rnd(ma50), "ma200": rnd(ma200), "d50": pct(p, ma50), "d200": pct(p, ma200)}
    yr = d[d.index >= ref - pd.Timedelta(days=365)]
    hi = float(np.nanmax(yr["High"].astype(float).values)) if "High" in yr and len(yr) else float(c.max())
    lo = float(np.nanmin(yr["Low"].astype(float).values)) if "Low" in yr and len(yr) else float(c.min())
    lo = lo if lo > 0 else float(c[c.index >= ref - pd.Timedelta(days=365)].min())
    hi, lo = max(hi, p), min(lo, p)
    res["r52"] = {"hi": rnd(hi), "lo": rnd(lo), "dHi": pct(p, hi), "dLo": pct(p, lo)}
    one = c[c.index >= ref - pd.Timedelta(days=372)]
    epoch = pd.Timestamp("1970-01-01")
    days = [int((x - epoch).days) for x in one.index]
    if days:
        d0 = days[0]
        res["daily"] = {"d0": d0, "t": [x - d0 for x in days], "c": [rnd(v) for v in one.values]}
    return res


# ---------------------------------------------------------------- Volumen
def week_start(idx):
    if isinstance(idx, pd.Timestamp):
        return (idx - pd.Timedelta(days=idx.weekday())).normalize()
    return (idx - pd.to_timedelta(idx.weekday, unit="D")).normalize()


def volume_block(m, src, d, sess, local_today, prof, now_ts):
    d = daily_dates(d)
    v = d["Volume"].astype(float).fillna(0)
    v = v[v > 0]
    if len(v) < 5:
        return None
    last_day = v.index[-1].date()
    partial = last_day == local_today and is_open(sess, now_ts) if m.get("cal") else last_day == NOW.date()
    hist = v.iloc[:-1].tail(20)
    avg20 = float(hist.mean()) if len(hist) else None
    today = float(v.iloc[-1])
    med = float(hist.median()) if len(hist) else None
    if med and today / med > 8:
        # Yahoo liefert bei manchen Indizes den letzten Tag in anderen Einheiten (z. B. Shanghai): Quelle verwerfen
        log(f"{m['name']}: Volumen von {src} unplausibel ({today / med:.0f}x Median), nächste Quelle")
        return None
    res = {"src": src, "proxy": src != m["yq"], "unit": m.get("unit", "Stück"), "day": last_day.isoformat(),
           "today": rnd(today, 4), "avg20": rnd(avg20, 4), "ratio": round(today / avg20, 2) if avg20 else None, "partial": bool(partial)}
    if partial and prof and prof.get("slots") and avg20:
        tz = ZoneInfo(prof.get("tz") or m["tz"])
        loc = datetime.fromtimestamp(now_ts, tz)
        mins = loc.hour * 60 + loc.minute
        done = 0.0
        for s in prof["slots"]:
            h, mi = map(int, s["l"].split(":"))
            st = h * 60 + mi
            if mins >= st + 30:
                done += s["s"]
            elif mins > st:
                done += s["s"] * (mins - st) / 30
        done /= 100
        if done >= 0.08:
            res["pace"] = round(today / (avg20 * done), 2)
            res["done"] = round(done * 100)
    # Wochen: Summe je Woche (Montag bis Sonntag), die laufende Woche ist unvollständig
    wk = v.groupby(week_start(v.index)).agg(["sum", "count"]).tail(12)
    cur_week = week_start(pd.Timestamp(local_today))
    res["weeks"] = [{"w": i.date().isoformat(), "v": rnd(r["sum"], 4), "n": int(r["count"]), "cur": bool(i == cur_week)}
                    for i, r in wk.iterrows()]
    # Wochentage: Ø-Volumen je Wochentag im Vergleich zum Ø aller Tage (letztes Jahr, ohne den laufenden Tag)
    full = v.iloc[:-1] if partial else v
    full = full[full.index >= full.index[-1] - pd.Timedelta(days=365)] if len(full) else full
    if len(full) >= 40:
        mean = full.mean()
        by = full.groupby(full.index.weekday).mean() / mean
        ndays = 7 if m.get("cls") == "crypto" else 5
        res["wd"] = [round(float(by.get(k, float("nan"))), 2) if k in by.index else None for k in range(ndays)]
    # Letzter Hexensabbat (dritter Freitag im März, Juni, September, Dezember): Volumen gegenüber den 20 Tagen davor
    try:
        for back in range(0, 15):
            mo = (local_today.month - 1 - back) % 12 + 1
            yr = local_today.year + ((local_today.month - 1 - back) // 12)
            if mo not in (3, 6, 9, 12):
                continue
            tf = third_friday(yr, mo)
            if tf >= local_today:
                continue
            ts = pd.Timestamp(tf)
            cand = v[v.index <= ts]
            if not len(cand) or (ts - cand.index[-1]).days > 3:
                continue
            before = v[v.index < cand.index[-1]].tail(20)
            if len(before) >= 10:
                res["witch"] = {"d": cand.index[-1].date().isoformat(), "x": round(float(cand.iloc[-1] / before.mean()), 2)}
            break
    except Exception:
        pass
    return res


# ---------------------------------------------------------------- Profil nach Uhrzeit
def profile_block(m, src, intra, daily, local_today):
    df = to_utc(intra)
    if "Volume" not in df:
        return None
    tz = m["tz"]
    loc = df.index.tz_convert(tz)
    t = pd.DataFrame({"v": df["Volume"].astype(float).fillna(0).values, "day": loc.date,
                      "slot": [f"{x.hour:02d}:{x.minute // 30 * 30:02d}" for x in loc]})
    t = t.groupby(["day", "slot"], as_index=False)["v"].sum()
    t = t[t["day"] != local_today]  # laufender Tag ist unvollständig
    tot = t.groupby("day")["v"].sum()
    good = tot[tot > 0].index
    t = t[t["day"].isin(good)]
    ndays = len(good)
    if ndays < 8:
        return None
    t["sh"] = t["v"] / t["day"].map(tot)
    cnt = t[t["v"] > 0].groupby("slot")["day"].nunique()
    keep = sorted(cnt[cnt >= ndays * 0.4].index)
    if len(keep) < 3:
        return None
    sh = t[t["slot"].isin(keep)].groupby("slot")["sh"].sum() / ndays
    sh = sh / sh.sum() * 100
    ref = local_today
    slots = []
    for s in keep:
        h, mi = map(int, s.split(":"))
        z = datetime.combine(ref, dtime(h, mi), ZoneInfo(tz)).astimezone(ZRH)
        slots.append({"l": s, "z": f"{z.hour:02d}:{z.minute:02d}", "zm": z.hour * 60 + z.minute, "s": round(float(sh[s]), 2)})
    res = {"src": src, "proxy": src != m["yq"], "days": int(ndays), "tz": tz, "slots": slots,
           "from": min(good).isoformat(), "to": max(good).isoformat()}
    if m.get("cls") != "crypto":
        res["first"] = slots[0]["s"]
        res["last"] = slots[-1]["s"]
        res["even"] = round(100 / len(slots), 2)
    # Wie viel vom Tagesvolumen fehlt in den 30-Minuten-Balken? (Auktionen, Blockhandel, Meldungen nach Schluss)
    try:
        if daily is not None:
            dv = daily_dates(daily)["Volume"].astype(float)
            per = t.groupby("day")["v"].sum()
            r = [per[k] / dv[pd.Timestamp(k)] for k in per.index if pd.Timestamp(k) in dv.index and dv[pd.Timestamp(k)] > 0]
            if len(r) >= 8:
                res["cov"] = round(float(np.median(r)), 3)
    except Exception:
        pass
    return res


# ---------------------------------------------------------------- Marktbreite aus der Watchlist
def breadth_all():
    kurse, basis = load_json(KURSE), load_json(BASIS)
    if not kurse or not basis:
        return {}
    q = kurse.get("items", {})
    groups = {}
    for it in basis.get("items", []):
        c = (q.get(it["id"]) or {}).get("c")
        if c is None or (q.get(it["id"]) or {}).get("stale"):
            continue
        keys = []
        if it.get("cls") == "crypto":
            keys.append("crypto")
        elif it.get("cls") == "stock":
            keys.append(it.get("region") or "us")
            yq = it.get("yq") or ""
            suf = yq.rsplit(".", 1)[-1] if "." in yq else ""
            if suf in ("SS", "SZ"):
                suf = "CN"
            if suf in ("T", "HK", "CN", "KS", "TW", "NS", "BO"):
                keys.append("NS" if suf == "BO" else suf)
        for k in keys:
            groups.setdefault(k, []).append({"id": it["id"], "name": it.get("name"), "c": c})
    out = {}
    for k, lst in groups.items():
        lst.sort(key=lambda x: x["c"], reverse=True)
        out[k] = {"n": len(lst), "up": sum(1 for x in lst if x["c"] > 0), "down": sum(1 for x in lst if x["c"] < 0),
                  "best": lst[:3], "worst": lst[::-1][:3], "t": kurse.get("generated")}
    return out


# ---------------------------------------------------------------- Termine der Grossen
def third_friday(y, mo):
    d = date(y, mo, 1)
    d += timedelta(days=(4 - d.weekday()) % 7)
    return d + timedelta(days=14)


def us_sessions(start, end):
    try:
        import exchange_calendars as xcals
        cal = xcals.get_calendar("XNYS", start=(start - timedelta(days=10)).isoformat(), end=(end + timedelta(days=20)).isoformat())
        return {s.date() for s in cal.sessions}
    except Exception as e:
        log(f"US-Kalender fehlt ({e}), nehme Montag bis Freitag")
        return {start + timedelta(days=k) for k in range(-10, (end - start).days + 20) if (start + timedelta(days=k)).weekday() < 5}


def termine(today, horizon=95):
    end = today + timedelta(days=horizon)
    biz = us_sessions(today, end)
    prev_biz = lambda d: next((d - timedelta(days=k) for k in range(0, 10) if (d - timedelta(days=k)) in biz), d)
    next_biz = lambda d: next((d + timedelta(days=k) for k in range(0, 10) if (d + timedelta(days=k)) in biz), d)
    out = []
    y, mo = today.year, today.month
    for k in range(5):
        yy, mm = y + (mo - 1 + k) // 12, (mo - 1 + k) % 12 + 1
        tf = prev_biz(third_friday(yy, mm))
        if mm in (3, 6, 9, 12):
            out.append({"d": tf.isoformat(), "k": "witch", "t": "Hexensabbat (grosser Verfall)",
                        "x": "Futures und Optionen auf Indizes und Aktien verfallen gleichzeitig. Am gleichen Abend werden S&P- und "
                             "Stoxx-Indizes angepasst. Indexfonds kaufen und verkaufen dann zum Schlusskurs: oft das höchste Volumen "
                             "des Quartals, vor allem in der Schlussauktion."})
        else:
            out.append({"d": tf.isoformat(), "k": "opex", "t": "Monatlicher Optionsverfall",
                        "x": "Aktien- und Indexoptionen verfallen. Händler sichern ihre Positionen ab oder lösen sie auf, "
                             "das bringt mehr Umsatz und manchmal Kurssprünge gegen Handelsschluss."})
        last = date(yy, mm, 1) + timedelta(days=32)
        last = prev_biz(date(last.year, last.month, 1) - timedelta(days=1))
        if mm in (3, 6, 9, 12):
            t, x = ("Jahresende" if mm == 12 else "Quartalsende"), (
                "Pensionskassen und Fonds bringen ihre Aufteilung zwischen Aktien und Obligationen zurück aufs Ziel "
                "(Rebalancing). Manche Fonds polieren vor dem Stichtag ihr Portfolio auf (Window Dressing).")
        else:
            t, x = "Monatsende", "Fonds verbuchen Zu- und Abflüsse und gleichen ihre Gewichte an; das Volumen steigt oft in der letzten Stunde."
        if mm in (2, 5, 8, 11):
            x += " Dazu setzt MSCI seine Index-Überprüfung zum Schlusskurs um: Indexfonds handeln dann grosse Pakete."
        out.append({"d": last.isoformat(), "k": "qend" if mm in (3, 6, 9, 12) else "mend", "t": t, "x": x})
    for qe in (date(y - 1, 12, 31), date(y, 3, 31), date(y, 6, 30), date(y, 9, 30), date(y, 12, 31), date(y + 1, 3, 31)):
        dl = next_biz(qe + timedelta(days=45))
        q = (qe.month - 1) // 3 + 1
        out.append({"d": dl.isoformat(), "k": "13f", "t": f"13F-Frist für Q{q} {qe.year}",
                    "x": "Bis heute müssen US-Fonds mit über 100 Mio. Dollar ihre Aktienbestände per Quartalsende bei der "
                         "US-Börsenaufsicht SEC melden. Danach sieht man, was Grosse wie JPMorgan oder Goldman Sachs gekauft "
                         "und verkauft haben, allerdings mit bis zu 45 Tagen Verspätung.", "link": "copytrading.html"})
    for f in FOMC:
        out.append({"d": f, "k": "fed", "t": "Zinsentscheid der US-Notenbank (Fed)",
                    "x": "Um 20:00 Schweizer Zeit gibt die Fed ihren Zinsentscheid bekannt, eine halbe Stunde später spricht der "
                         "Fed-Chef. In diesen Minuten handeln Grossbanken und Hedgefonds besonders viel."})
    out = [e for e in out if today <= date.fromisoformat(e["d"]) <= end]
    seen, uniq = set(), []
    for e in sorted(out, key=lambda e: (e["d"], e["k"])):
        if (e["d"], e["k"]) not in seen:
            seen.add((e["d"], e["k"]))
            uniq.append(e)
    return uniq


# ---------------------------------------------------------------- Ablauf
def build(with_profile):
    t_start = time.time()
    prev = load_json(OUT) or {}
    prev_m = {m["id"]: m for m in prev.get("markets", []) if isinstance(m, dict) and m.get("id")}
    idx_syms = [m["yq"] for m in MARKETS]
    vol_syms = [s for m in MARKETS for s in m["vol"] if s not in idx_syms]
    daily, vdaily, intra = {}, {}, {}
    try:
        daily = download(idx_syms, period="2y", interval="1d")
    except Exception as e:
        log(f"Tageskurse fehlgeschlagen: {e}")
    try:
        vdaily = download(vol_syms, period="1y", interval="1d")
    except Exception as e:
        log(f"Volumen-ETFs fehlgeschlagen: {e}")
    try:
        intra = download(idx_syms, period="5d", interval="15m")
    except Exception as e:
        log(f"Intraday fehlgeschlagen: {e}")
    log(f"Tageskurse {len(daily)}/{len(idx_syms)}, Volumen-ETFs {len(vdaily)}/{len(vol_syms)}, Intraday {len(intra)}/{len(idx_syms)} "
        f"({time.time() - t_start:.0f} s)")
    alld = dict(vdaily)
    alld.update(daily)

    prof_frames = {}
    need_prof = with_profile or not any(p.get("profil") for p in prev_m.values())
    if need_prof:
        try:
            psyms = [s for m in MARKETS for s in m["prof"]]
            prof_frames = download(psyms, period="60d", interval="30m")
            log(f"Profil: 30-Minuten-Balken für {len(prof_frames)}/{len(set(psyms))} ({time.time() - t_start:.0f} s)")
        except Exception as e:
            log(f"Profil fehlgeschlagen: {e}")

    breadth = {}
    try:
        breadth = breadth_all()
    except Exception as e:
        log(f"Marktbreite fehlgeschlagen: {e}")

    now_ts = int(NOW.timestamp())
    markets = []
    for m in MARKETS:
        old = prev_m.get(m["id"], {})
        try:
            tz = ZoneInfo(m["tz"])
            local_today = NOW.astimezone(tz).date()
            sess = sessions(m, local_today)
            row = {k: m.get(k) for k in ("id", "name", "yq", "region", "cur", "info", "kind", "tz")}
            row["cls"] = m.get("cls", "stock")
            row["sess"] = sess
            row["h24"] = not m.get("cal")
            d = daily.get(m["yq"])
            if d is not None and len(d) >= 2:
                row.update(perf_block(m, d, intra.get(m["yq"]), local_today, old))
            else:
                for k in ("p", "prev", "c", "t", "perf", "trend", "r52", "daily", "spark", "i"):
                    if old.get(k) is not None:
                        row[k] = old[k]
                if old:
                    row["stale"] = True
                    log(f"{m['name']}: keine Tageskurse, alte Werte bleiben")
            # Profil nach Uhrzeit
            prof = None
            if need_prof:
                for s in m["prof"]:
                    f = prof_frames.get(s)
                    if f is not None and "Volume" in f and (f["Volume"].astype(float).fillna(0) > 0).mean() >= 0.5:
                        prof = profile_block(m, s, f, alld.get(s), local_today)
                        if prof:
                            break
                if prof is None and old.get("profil"):
                    prof = old["profil"]
            else:
                prof = old.get("profil")
            if prof:
                row["profil"] = prof
            # Volumen
            vb = None
            for s in m["vol"]:
                f = alld.get(s)
                if vol_ok(f):
                    srcm = m if s == m["yq"] or s.split(".")[-1] in ("SW", "DE", "T", "HK", "SS", "KS", "TW", "NS") else dict(m, tz="America/New_York", cal="XNYS")
                    vb = volume_block(m, s, f, sess if srcm is m else sessions(srcm, NOW.astimezone(ZoneInfo(srcm["tz"])).date()),
                                      NOW.astimezone(ZoneInfo(srcm["tz"])).date(), prof if (prof and prof.get("src") == s) else None, now_ts)
                    if vb:
                        if srcm is not m:
                            vb["usHours"] = True
                        break
            if vb is None and old.get("vol") and m["vol"]:
                vb = dict(old["vol"], stale=True)
            if vb:
                row["vol"] = vb
            if m.get("breadth") and breadth.get(m["breadth"]):
                row["breadth"] = breadth[m["breadth"]]
            row["open"] = bool(m.get("cls") == "crypto" or is_open(sess, now_ts))
            if row.get("p") is None and not old:
                log(f"{m['name']}: keine Daten, ausgelassen")
                continue
            markets.append(row)
        except Exception as e:
            log(f"{m['name']}: Fehler {e}")
            traceback.print_exc()
            if old:
                markets.append(dict(old, stale=True))
    try:
        tm = termine(NOW.astimezone(ZRH).date())
    except Exception as e:
        log(f"Termine fehlgeschlagen: {e}")
        tm = prev.get("termine", [])
    out = {"generated": NOW.isoformat(timespec="seconds"), "markets": markets, "termine": tm,
           "profilGenerated": NOW.isoformat(timespec="seconds") if (need_prof and prof_frames) else prev.get("profilGenerated")}
    if markets or not OUT.exists():
        OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for r in markets:
        v, pr = r.get("vol") or {}, r.get("profil") or {}
        log(f"{r['name']:<20} {r.get('p')!s:>10} {r.get('c')!s:>6} %  Volumen {v.get('src', '-')} {v.get('ratio', '-')}x  "
            f"Profil {pr.get('src', '-')} ({pr.get('days', 0)} Tage){'  ALT' if r.get('stale') else ''}")
    log(f"maerkte.json: {len(markets)} Märkte, {len(tm)} Termine, {time.time() - t_start:.0f} s")


if __name__ == "__main__":
    SITE.mkdir(exist_ok=True)
    try:
        build("--profil" in sys.argv)
    except Exception as e:
        log(f"Märkte fehlgeschlagen: {e}")
        traceback.print_exc()
    sys.exit(0)
