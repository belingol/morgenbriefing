#!/usr/bin/env python3
"""Copytrading: 13F-Pflichtmeldungen grosser Banken, Fonds und Investoren -> site/copytrading.json

Quelle: SEC EDGAR (gratis, ohne Schlüssel). Je Haus:
  Submissions-JSON -> die zwei neusten Quartale 13F-HR (Nachträge 13F-HR/A nur, wenn das Original fehlt)
  -> Informationstabelle (XML) als Strom lesen, nach CUSIP zusammenfassen (Put/Call getrennt)
  -> Quartale vergleichen: neu, aufgestockt, reduziert, verkauft.
Unveränderte Meldungen (gleiche Accession-Nummern) werden aus der bisherigen Datei übernommen.
Lehnt die SEC ab (403/429) oder fehlt das Netz, bleibt die bisherige Datei stehen und das Skript endet mit 0.

  python scripts/build_13f.py          normaler Lauf
  python scripts/build_13f.py --alle   alles neu laden, Zwischenspeicher ignorieren
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'site' / 'copytrading.json'
WATCH = ROOT / 'config' / 'watchlist.json'
UA = (os.environ.get('SEC_USER_AGENT') or '').strip() or 'Mozilla/5.0 (compatible; briefing-bot/1.0)'
PAUSE = 0.15          # höchstens ~7 Anfragen pro Sekunde (SEC erlaubt 10)
TOP_H = 60            # gespeicherte grösste Positionen je Haus
TOP_MOVES = 12        # grösste Käufe / Verkäufe je Haus
TOP_MV = 150          # Käufe / Verkäufe je Haus für "Was die Grossen gemeinsam machen"
CHG_TOL = 0.01        # unter 1 % Stückzahl-Änderung gilt als unverändert

# Haus: CIKs (erste passende mit neuster Meldung gewinnt), Namensprüfung gegen die SEC, Profil
FILERS = [
    dict(id='jpm', ciks=[19617], match=r'JPMORGAN', name='JPMorgan Chase', type='Bank', hq='New York', color='#1F5AA6',
         style='Grösste US-Bank. Der 13F zeigt vor allem Kundendepots, Market-Making und Absicherungen.',
         about='Die Positionen gehören grösstenteils Kundinnen und Kunden der Vermögensverwaltung oder dienen dem Handel und der '
               'Absicherung. Das ist eher ein Bild des Marktes als eine eigene Wette.'),
    dict(id='gs', ciks=[886982], match=r'GOLDMAN', name='Goldman Sachs', type='Bank', hq='New York', color='#6F8FB5',
         style='Investmentbank mit viel Handel für Kunden, Absicherungen und Optionen.',
         about='Ein grosser Teil sind Handelsbestände und Absicherungen für Kundengeschäfte, dazu viele Optionen. '
               'Käufe und Verkäufe sagen darum wenig über eine Meinung der Bank.'),
    dict(id='ms', ciks=[895421], match=r'MORGAN STANLEY', name='Morgan Stanley', type='Bank', hq='New York', color='#0B6E99',
         style='Riesige Vermögensverwaltung für Privatkunden, sehr breit, nahe am Gesamtmarkt.',
         about='Morgan Stanley verwaltet über Wealth Management sehr viele Privatdepots. Der 13F spiegelt darum vor allem, was '
               'die Kundschaft hält, plus Handel und Absicherungen.'),
    dict(id='bac', ciks=[70858], match=r'BANK OF AMERICA', name='Bank of America', type='Bank', hq='Charlotte', color='#C8102E',
         style='Merrill Lynch und Kundenportfolios: sehr breit, nahe am Gesamtmarkt.',
         about='Mit Merrill Lynch eine der grössten Vermögensverwaltungen der USA. Die Meldung zeigt hauptsächlich Kundengelder, '
               'Handel und Absicherungen.'),
    dict(id='citi', ciks=[831001], match=r'CITIGROUP', name='Citigroup', type='Bank', hq='New York', color='#0F7BC2',
         style='Globale Bank mit viel Handel; Positionen oft Absicherungen für Kundengeschäfte.',
         about='Citi handelt weltweit für Firmen und Investoren. Viele Positionen sind Absicherungen von Derivaten und keine '
               'langfristigen Anlagen.'),
    dict(id='ubs', ciks=[1610520], match=r'\bUBS\b', name='UBS', type='Bank', hq='Zürich', color='#E60000',
         style='Schweizer Grossbank und grösster Vermögensverwalter für Reiche: US-Aktien in Kundendepots und Handel.',
         about='Die UBS meldet die US-Aktien, die sie für Kundinnen und Kunden verwaltet, und ihre Handelsbestände. '
               'Das zeigt, was vermögende Anleger weltweit halten, mehr als eine Meinung der Bank.'),
    dict(id='blk', ciks=[2012383, 1364742], match=r'BLACKROCK', name='BlackRock', type='Vermögensverwalter', hq='New York',
         color='#4A5568',
         style='Grösster Vermögensverwalter der Welt, vor allem ETFs und Indexfonds: bildet den Markt ab.',
         about='BlackRock (iShares) kauft vor allem, weil Geld in Indexfonds fliesst. Gewichte folgen dem Börsenwert der Firmen. '
               'Interessant als Massstab: Wer anders gewichtet als BlackRock, wettet bewusst.'),
    dict(id='brk', ciks=[1067983], match=r'BERKSHIRE', name='Berkshire Hathaway', type='Investor', hq='Omaha', color='#5B3A8C',
         style='Warren Buffetts Holding: langfristig, wenige grosse Positionen, selten Umschichtungen.',
         about='Seit 2026 von Greg Abel geführt, im Stil von Warren Buffett: Qualitätsfirmen kaufen und jahrelang halten. '
               'Neue Positionen sind selten und darum besonders beachtet.'),
    dict(id='bw', ciks=[1350694], match=r'BRIDGEWATER', name='Bridgewater', type='Hedgefonds', hq='Westport', color='#00807F',
         style='Von Ray Dalio gegründet: Makro-Strategie, sehr breit gestreut, viele ETFs.',
         about='Bridgewater setzt auf Wirtschaftszyklen, Zinsen und Währungen. Im 13F sieht man nur den Aktienteil, oft breite '
               'ETFs und grosse Indextitel. Anleihen und Termingeschäfte fehlen.'),
    dict(id='ren', ciks=[1037389], match=r'RENAISSANCE', name='Renaissance Technologies', type='Hedgefonds', hq='New York',
         color='#7A5C00',
         style='Quantitativ: Computermodelle handeln Tausende Titel, sehr hohe Umschichtung.',
         about='Renaissance handelt mit mathematischen Modellen. Einzelne Positionen sagen wenig, sie wechseln oft innerhalb '
               'von Tagen. Ein Quartalsbild ist hier nur eine Momentaufnahme.'),
    dict(id='cit', ciks=[1423053], match=r'CITADEL', name='Citadel', type='Hedgefonds', hq='Miami', color='#1D3557',
         style='Ken Griffin: viele Teams, sehr viele Optionen und Absicherungen, hohe Umschichtung.',
         about='Citadel Advisors betreibt viele Strategien parallel und sichert sich stark ab. Puts und Calls machen einen grossen '
               'Teil aus, darum ist die Richtung der Wette aus dem 13F kaum ablesbar.'),
    dict(id='psq', ciks=[1336528], match=r'PERSHING', name='Pershing Square', type='Hedgefonds', hq='New York', color='#2E7D32',
         style='Bill Ackman: konzentriert auf rund 10 Titel, aktivistisch und langfristig.',
         about='Ackman kauft grosse Anteile an wenigen Firmen und redet bei der Strategie mit. Wenige Positionen, darum hat '
               'jede Änderung Gewicht.'),
    dict(id='scion', ciks=[1649339], match=r'SCION', name='Scion (Michael Burry)', type='Hedgefonds', hq='Saratoga', color='#B23A48',
         style='Michael Burry aus «The Big Short»: konträr, wenige Titel, oft Optionen.',
         about='Burry wettet gerne gegen die Masse, oft mit Put-Optionen. Er hat Scion Ende 2025 als Verwalter abgemeldet, '
               'die Daten können darum alt sein.'),
    dict(id='duq', ciks=[1536411], match=r'DUQUESNE', name='Duquesne (Druckenmiller)', type='Investor', hq='New York', color='#C77700',
         style='Stanley Druckenmiller: flexibel, Makro plus Wachstumstitel, wechselt schnell.',
         about='Druckenmillers Family Office verwaltet sein eigenes Geld. Er setzt auf grosse Trends und steigt rasch aus, '
               'wenn sich das Bild ändert.'),
    dict(id='soros', ciks=[1029160], match=r'SOROS', name='Soros Fund Management', type='Investor', hq='New York', color='#6A4C93',
         style='Family Office von George Soros: Makro und Einzeltitel, viele Wechsel, auch Optionen.',
         about='Heute von Alex Soros geführt. Mischung aus Makro-Ideen, Einzeltiteln und Optionen, mit spürbarer Umschichtung '
               'von Quartal zu Quartal.'),
    dict(id='appa', ciks=[1656456], match=r'APPALOOSA', name='Appaloosa (David Tepper)', type='Hedgefonds', hq='Miami', color='#8C564B',
         style='David Tepper: konzentriert auf grosse Tech- und Wachstumstitel, mutig bei Erholungen.',
         about='Tepper ist bekannt für grosse Wetten auf Erholungen nach Krisen. Das Depot ist meist auf wenige grosse US- und '
               'China-Titel konzentriert.'),
    dict(id='tiger', ciks=[1167483], match=r'TIGER GLOBAL', name='Tiger Global', type='Hedgefonds', hq='New York', color='#E07A00',
         style='Chase Coleman: Wachstum und Technologie, konzentriert auf Internet- und Softwaretitel.',
         about='Tiger Global setzt auf schnell wachsende Tech-Firmen und hält wenige grosse Positionen. Stark von Tech-Stimmung '
               'abhängig.'),
    dict(id='ark', ciks=[1697748], match=r'\bARK\b', name='ARK Invest (Cathie Wood)', type='Vermögensverwalter', hq='St. Petersburg',
         color='#7B2CBF',
         style='Cathie Wood: «disruptive» Innovation wie KI, Robotik, Genomik und Krypto, aktive ETFs.',
         about='ARK verwaltet aktive ETFs mit Zukunftsthemen. Sie handelt häufig und veröffentlicht ihre Trades sogar täglich, '
               'der 13F zeigt nur den Quartalsstand.'),
]


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- HTTP (höflich zur SEC)
class Blocked(Exception):
    pass


_last = [0.0]


def _request(url, timeout=60):
    for attempt in range(3):
        wait = PAUSE - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate',
                                                   'Accept': 'application/json, application/xml, text/xml, */*'})
        try:
            r = urllib.request.urlopen(req, timeout=timeout)
            _last[0] = time.time()
            return r
        except urllib.error.HTTPError as e:
            _last[0] = time.time()
            if e.code == 403:
                raise Blocked(f'HTTP 403 bei {url}')
            if e.code == 429:
                if attempt < 2:
                    time.sleep(10)
                    continue
                raise Blocked(f'HTTP 429 bei {url}')
            if e.code == 404 or attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
            _last[0] = time.time()
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


class _Inflate:
    """Kleiner Datei-Wrapper für deflate-Antworten."""

    def __init__(self, f):
        self.f, self.d = f, zlib.decompressobj()

    def read(self, n=65536):
        while True:
            chunk = self.f.read(65536)
            if not chunk:
                return self.d.flush()
            out = self.d.decompress(chunk)
            if out:
                return out


def _body(r):
    enc = (r.headers.get('Content-Encoding') or '').lower()
    if enc == 'gzip':
        return gzip.GzipFile(fileobj=r)
    if enc == 'deflate':
        return _Inflate(r)
    return r


def get_json(url):
    r = _request(url)
    try:
        return json.load(_body(r))
    finally:
        r.close()


class open_stream:
    """with open_stream(url) as f: … — Antwort als Datei-Strom, ohne alles in den Speicher zu laden."""

    def __init__(self, url):
        self.url = url

    def __enter__(self):
        self.r = _request(self.url, timeout=120)
        return _body(self.r)

    def __exit__(self, *a):
        self.r.close()


# ---------------------------------------------------------------- Namen -> Ticker / Watchlist
DROP = {'INC', 'INCORPORATED', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LTD', 'LIMITED', 'PLC', 'HOLDINGS', 'HOLDING', 'HLDGS',
        'HLDG', 'GROUP', 'GRP', 'CL', 'CLASS', 'COM', 'NEW', 'THE', 'LLC', 'LP', 'SA', 'AG', 'NV', 'SE', 'ADR', 'ADS', 'SPONSORED',
        'SPON', 'ORD', 'SHS', 'DEL', 'DE', 'CAP', 'STK'}
ABBR = {'MFG': 'MANUFACTURING', 'INTL': 'INTERNATIONAL', 'INTERNATL': 'INTERNATIONAL', 'SVCS': 'SERVICES', 'SYS': 'SYSTEMS',
        'TECHNOLOGIES': 'TECH', 'TECHNOLOGY': 'TECH', 'COMMUNICATIONS': 'COMM', 'COMMUNICATION': 'COMM', 'FINL': 'FINANCIAL',
        'INDS': 'INDUSTRIES', 'PPTYS': 'PROPERTIES', 'ENTMT': 'ENTERTAINMENT', 'PHARMACEUTICALS': 'PHARMA',
        'PHARMACEUTICAL': 'PHARMA', 'SEMICONDUCTORS': 'SEMICONDUCTOR', 'AMER': 'AMERICA', 'BANCORPORATION': 'BANCORP'}


def norm(s):
    s = str(s or '').upper().replace('.COM', ' COM ')
    s = re.sub(r'[^A-Z0-9]+', ' ', s)
    toks = [ABBR.get(t, t) for t in s.split()]
    toks = [t for t in toks if t not in DROP and len(t) > 1]
    return ' '.join(toks)


def load_ticker_map():
    try:
        d = get_json('https://www.sec.gov/files/company_tickers.json')
    except Blocked:
        raise
    except Exception as e:  # noqa: BLE001
        log('Tickerliste der SEC nicht erreichbar:', e)
        return {}
    out = {}
    rows = d.values() if isinstance(d, dict) else d
    for r in rows:
        k = norm(r.get('title'))
        if k and k not in out:
            out[k] = str(r.get('ticker') or '').upper()
    log(f'Tickerliste: {len(out)} Namen')
    return out


def load_watchlist():
    try:
        w = json.loads(WATCH.read_text(encoding='utf-8'))
    except Exception as e:  # noqa: BLE001
        log('Watchlist nicht lesbar:', e)
        return {}, {}, {}, ''
    by_name, by_tick, names = {}, {}, {}
    for it in w.get('items', []):
        mk = it.get('market')
        if mk in ('crypto', 'fx', 'cmd') or not it.get('id'):
            continue
        wid = it['id']
        names[wid] = it.get('name') or wid
        for n in [it.get('name')] + list(it.get('aliases') or []):
            k = norm(n)
            if k and len(k) >= 3:
                by_name.setdefault(k, wid)
        ticks = [it.get('fh')] + ([it.get('id'), it.get('yq')] if mk == 'us' else [])
        for t in ticks:
            if t and re.fullmatch(r'[A-Z][A-Z0-9.\-]{0,7}', str(t)):
                by_tick.setdefault(str(t).upper().replace('.', '-'), wid)
    sig = hashlib.sha1(','.join(sorted(names)).encode()).hexdigest()[:12]
    return by_name, by_tick, names, sig


FUNDLIKE = re.compile(r'\b(TR|TRUST|FD|FDS|FUND|FUNDS|ETF|ETFS|INDEX|SER|SERIES|PORTFOLIO|SELECT SECTOR)\b')


def map_name(issuer, tick_map, wl_name, wl_tick):
    k = norm(issuer)
    if FUNDLIKE.search(k):  # «ISHARES TR» steht für Hunderte ETFs: nicht über den Namen zuordnen
        return '', None
    t = tick_map.get(k, '')
    w = wl_tick.get(t.replace('.', '-')) if t else None
    if not w:
        w = wl_name.get(k)
    return t, w


# ---------------------------------------------------------------- 13F lesen
def strip(tag):
    return tag.rsplit('}', 1)[-1]


def parse_infotable(fobj, thousands=False):
    """Informationstabelle als Strom lesen. Gibt {key: [wert $, stück, name, klasse, art, put/call]} zurück."""
    agg = {}
    root = None
    rows = 0
    for ev, el in ET.iterparse(fobj, events=('start', 'end')):
        if root is None:
            root = el
            continue
        if ev != 'end' or strip(el.tag) != 'infoTable':
            continue
        f = {}
        for c in el.iter():
            t = strip(c.tag)
            if c.text and c.text.strip() and t not in f:
                f[t] = c.text.strip()
        root.clear()
        rows += 1
        cusip = re.sub(r'[^0-9A-Za-z]', '', f.get('cusip', '')).upper()
        name = re.sub(r'\s+', ' ', f.get('nameOfIssuer', '')).strip()
        if not cusip and not name:
            continue
        try:
            val = float(f.get('value', '0').replace(',', ''))
        except ValueError:
            val = 0.0
        try:
            sh = float(f.get('sshPrnamt', '0').replace(',', ''))
        except ValueError:
            sh = 0.0
        pc = f.get('putCall', '').strip().lower()
        pc = 'Put' if pc.startswith('put') else 'Call' if pc.startswith('call') else ''
        key = (cusip or norm(name)) + ('|' + pc[0] if pc else '')
        a = agg.get(key)
        if a is None:
            agg[key] = [val, sh, name, f.get('titleOfClass', '').strip(), f.get('sshPrnamtType', 'SH').strip().upper(), pc]
        else:
            a[0] += val
            a[1] += sh
    # Werte: seit 2023 in Dollar, vorher in Tausend. Manche melden weiter in Tausend: am Stückpreis erkennen.
    prices = sorted(a[0] / a[1] for a in agg.values() if a[4] == 'SH' and not a[5] and a[1] > 0 and a[0] > 0)
    scale = 1000.0 if thousands else 1.0
    if prices and not thousands and prices[len(prices) // 2] < 0.5:
        scale = 1000.0
        log('   Werte offenbar in Tausend Dollar gemeldet, umgerechnet')
    if scale != 1.0:
        for a in agg.values():
            a[0] *= scale
    return agg, rows


def pick_filings(sub):
    rec = (sub.get('filings') or {}).get('recent') or {}
    forms = rec.get('form') or []
    by_q = {}
    for i, form in enumerate(forms):
        if form not in ('13F-HR', '13F-HR/A'):
            continue
        try:
            acc, fd, rd = rec['accessionNumber'][i], rec['filingDate'][i], rec['reportDate'][i]
        except (KeyError, IndexError):
            continue
        if not rd or not acc:
            continue
        p = by_q.setdefault(rd, {'o': [], 'a': []})
        p['o' if form == '13F-HR' else 'a'].append((fd, acc, form))
    out = []
    for rd in sorted(by_q, reverse=True):
        cand = by_q[rd]['o'] or by_q[rd]['a']
        fd, acc, form = max(cand)
        out.append({'q': rd, 'filed': fd, 'acc': acc, 'form': form})
        if len(out) == 2:
            break
    return out


def find_table(cik, acc):
    base = f'https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace("-", "")}/'
    d = get_json(base + 'index.json')
    items = ((d or {}).get('directory') or {}).get('item') or []
    xmls = [i for i in items if str(i.get('name', '')).lower().endswith('.xml') and str(i.get('name', '')).lower() != 'primary_doc.xml']
    if not xmls:
        return None

    def size(i):
        try:
            return int(i.get('size') or 0)
        except (TypeError, ValueError):
            return 0
    pref = [i for i in xmls if re.search(r'info|table|13f', str(i.get('name', '')), re.I)]
    best = max(pref or xmls, key=size)
    return base + best['name']


def load_quarter(cik, pick):
    url = find_table(cik, pick['acc'])
    if not url:
        raise ValueError(f'keine Informationstabelle in {pick["acc"]}')
    t0 = time.time()
    with open_stream(url) as f:
        agg, rows = parse_infotable(f, thousands=pick['filed'] < '2023-01-03')
    log(f'   {pick["q"]}: {rows} Zeilen, {len(agg)} Positionen ({time.time() - t0:.1f} s)')
    return agg


# ---------------------------------------------------------------- Auswertung
def status(sh_now, sh_prev):
    if sh_prev is None or sh_prev <= 0:
        return 'N' if sh_now > 0 else '='
    if sh_now <= 0:
        return 'V'
    r = sh_now / sh_prev - 1
    return 'A' if r > CHG_TOL else 'R' if r < -CHG_TOL else '='


def analyse(cur, prev, names):
    """cur/prev: {key: [wert, stück, name, klasse, art, pc]}. names wird mit Namen gefüllt."""
    total = sum(a[0] for a in cur.values())
    total_p = sum(a[0] for a in prev.values()) if prev else 0.0
    for src in (prev or {}), cur:
        for k, a in src.items():
            c = k.split('|')[0]
            names[c] = {'n': a[2], 'k': a[3]}
    rows = []
    bought = sold = 0.0
    cnt = Counter()
    for k in set(cur) | set(prev or {}):
        a, b = cur.get(k), (prev or {}).get(k)
        sh, v = (a[1], a[0]) if a else (0.0, 0.0)
        shp, vp = (b[1], b[0]) if b else (0.0, 0.0)
        s = status(sh, shp) if prev is not None else ''
        price = v / sh if sh > 0 else (vp / shp if shp > 0 else 0.0)
        price_p = vp / shp if shp > 0 else price
        buy = max(0.0, sh - shp) * price if prev is not None else 0.0
        sell = max(0.0, shp - sh) * price_p if prev is not None else 0.0
        bought += buy
        sold += sell
        if s:
            cnt[s] += 1
        pc = (a or b)[5]
        d = round((sh / shp - 1) * 100, 1) if shp > 0 and sh > 0 else None
        rows.append({'c': k.split('|')[0], 'o': pc, 'v': round(v), 'vp': round(vp), 'sh': round(sh), 'shp': round(shp), 's': s, 'd': d,
                     'buy': buy, 'sell': sell})
    rows.sort(key=lambda r: -r['v'])
    held = [r for r in rows if r['v'] > 0]
    top10 = sum(r['v'] for r in held[:10]) / total if total else 0
    opt = sum(r['v'] for r in held if r['o']) / total if total else 0
    put = sum(r['v'] for r in held if r['o'] == 'Put') / total if total else 0
    turn = (bought + sold) / (total + total_p) if prev is not None and (total + total_p) else None

    def slim(r, extra=None):
        o = {'c': r['c'], 'v': r['v'], 's': r['s']}
        if r['o']:
            o['o'] = r['o']
        if r['d'] is not None:
            o['d'] = r['d']
        if extra:
            o.update(extra)
        return o
    h = [slim(r, {'w': round(r['v'] / total * 100, 2) if total else 0, 'sh': r['sh']}) for r in held[:TOP_H]]
    buys = sorted((r for r in rows if r['buy'] > 0), key=lambda r: -r['buy'])
    sells = sorted((r for r in rows if r['sell'] > 0), key=lambda r: -r['sell'])
    res = {
        'total': round(total), 'totalPrev': round(total_p) if prev is not None else None,
        'n': len(held), 'nPrev': sum(1 for b in prev.values() if b[0] > 0) if prev is not None else None,
        'top10': round(top10 * 100, 1), 'opt': round(opt * 100, 1), 'put': round(put * 100, 1),
        'turn': round(turn * 100, 1) if turn is not None else None,
        'cnt': {'N': cnt['N'], 'A': cnt['A'], 'R': cnt['R'], 'V': cnt['V']},
        'buyV': round(bought), 'sellV': round(sold),
        'h': h,
        'buys': [slim(r, {'x': round(r['buy'])}) for r in buys[:TOP_MOVES]],
        'sells': [slim(r, {'x': round(r['sell'])}) for r in sells[:TOP_MOVES]],
        # nur Aktien (ohne Optionen) für die gemeinsame Sicht
        'mv': {'b': [[r['c'], round(r['buy']), r['s']] for r in buys if not r['o']][:TOP_MV],
               's': [[r['c'], round(r['sell']), r['s']] for r in sells if not r['o']][:TOP_MV]},
    }
    return res, rows, total


def watch_view(rows, total, wl_of, has_prev):
    """Alle Watchlist-Titel eines Hauses (ohne Optionen), Aktienklassen zusammengezählt: {id: [wert, gewicht, status]}."""
    agg = {}
    for r in rows:
        if r['o']:
            continue
        w = wl_of(r['c'])
        if not w:
            continue
        a = agg.setdefault(w, [0, 0, 0, 0])
        a[0] += r['v']
        a[1] += r['vp']
        a[2] += r['sh']
        a[3] += r['shp']
    out = {}
    for w, (v, vp, sh, shp) in agg.items():
        if v <= 0 and vp <= 0:
            continue
        s = status(sh, shp) if has_prev else ''
        out[w] = [round(v), round(v / total * 100, 2) if total else 0, s]
    return out


def most_common_q(filers):
    c = Counter(f['q'] for f in filers if f.get('q'))
    return c.most_common(1)[0][0] if c else None


def consensus(filers, key_of, q):
    res = {}
    for side in ('b', 's'):
        agg = defaultdict(lambda: {'f': [], 'x': 0})
        for f in filers:
            if f.get('q') != q or not f.get('mv'):
                continue
            seen = set()
            for c, x, s in f['mv'][side]:
                k = key_of(c)
                if k in seen:
                    continue
                seen.add(k)
                a = agg[k]
                a['f'].append([f['id'], s])
                a['x'] += x
                a.setdefault('c', c)
        top = sorted(agg.items(), key=lambda kv: (-len(kv[1]['f']), -kv[1]['x']))[:20]
        res[side] = [{'c': v['c'], 'n': len(v['f']), 'x': v['x'], 'f': v['f']} for k, v in top if len(v['f']) >= 2]
    return res


def watch_cross(filers, wl_names):
    acc = defaultdict(lambda: {'f': [], 'cnt': Counter()})
    for f in filers:
        for w, (v, wt, s) in (f.get('wl') or {}).items():
            a = acc[w]
            a['f'].append([f['id'], v, wt, s])
            a['cnt'][s] += 1
    out = []
    for w, a in acc.items():
        held = sum(1 for x in a['f'] if x[1] > 0)
        out.append({'id': w, 'name': wl_names.get(w, w), 'held': held, 'N': a['cnt']['N'], 'A': a['cnt']['A'],
                    'R': a['cnt']['R'], 'V': a['cnt']['V'], 'f': sorted(a['f'], key=lambda x: -x[1])})
    out.sort(key=lambda x: (-x['held'], -(x['A'] + x['N']), x['name']))
    return out


# ---------------------------------------------------------------- Hauptablauf
def load_prev():
    try:
        d = json.loads(OUT.read_text(encoding='utf-8'))
        return d if isinstance(d, dict) else None
    except Exception:  # noqa: BLE001
        return None


def resolve(f):
    """Passende CIK mit neuster 13F-Meldung finden, Namen prüfen."""
    best = None
    for cik in f['ciks']:
        try:
            sub = get_json(f'https://data.sec.gov/submissions/CIK{int(cik):010d}.json')
        except Blocked:
            raise
        except Exception as e:  # noqa: BLE001
            log(f'   CIK {cik}: nicht abrufbar ({e})')
            continue
        ename = str(sub.get('name') or '')
        if not re.search(f['match'], ename.upper()):
            log(f'   CIK {cik}: Name «{ename}» passt nicht zu {f["name"]}, übersprungen')
            continue
        picks = pick_filings(sub)
        if not picks:
            log(f'   CIK {cik} ({ename}): keine 13F-HR-Meldung gefunden')
            continue
        if best is None or picks[0]['filed'] > best[2][0]['filed']:
            best = (cik, ename, picks)
    return best


def main():
    full = '--alle' in sys.argv
    prev = load_prev() or {}
    prev_f = {f['id']: f for f in prev.get('filers', []) if isinstance(f, dict) and f.get('id')}
    prev_sec = prev.get('sec') or {}
    wl_name, wl_tick, wl_names, wl_sig = load_watchlist()
    if prev.get('wlSig') != wl_sig and prev_f:
        log('Watchlist hat sich geändert: alle Häuser neu laden')
        full = True
    log(f'User-Agent: {"aus SEC_USER_AGENT" if os.environ.get("SEC_USER_AGENT") else "allgemein"}')

    names = {}
    out_f, fresh, kept, blocked = [], 0, 0, None
    tick_map = None
    for f in FILERS:
        old = prev_f.get(f['id'])
        if blocked:
            if old:
                out_f.append(old)
                kept += 1
            continue
        log(f'{f["name"]}:')
        try:
            best = resolve(f)
            if not best:
                if old:
                    out_f.append(old)
                    kept += 1
                continue
            cik, ename, picks = best
            accs = [p['acc'] for p in picks]
            if old and not full and old.get('acc') == accs:
                log('   unverändert, aus der bisherigen Datei übernommen')
                out_f.append(old)
                kept += 1
                continue
            cur = load_quarter(cik, picks[0])
            prv = load_quarter(cik, picks[1]) if len(picks) > 1 else None
        except Blocked as e:
            blocked = str(e)
            log(f'!! Die SEC lehnt die Anfragen ab ({e}). Bisherige Daten bleiben stehen.')
            log('!! Abhilfe: im Repository eine Variable SEC_USER_AGENT mit Name und Kontaktadresse setzen, '
                'z. B. "Morgenbriefing kontakt@example.org".')
            if old:
                out_f.append(old)
                kept += 1
            continue
        except Exception as e:  # noqa: BLE001
            log(f'   Fehler: {e!r}')
            if old:
                out_f.append(old)
                kept += 1
            continue
        if not cur:
            log('   leere Informationstabelle, übersprungen')
            if old:
                out_f.append(old)
                kept += 1
            continue
        if tick_map is None:
            try:
                tick_map = load_ticker_map()
            except Blocked:
                tick_map = {}
        res, rows, total = analyse(cur, prv, names)
        res['_rows'] = rows
        res['_total'] = total
        res['_hasPrev'] = prv is not None
        prof = {k: f[k] for k in ('id', 'name', 'type', 'hq', 'color', 'style', 'about')}
        prof.update({'cik': cik, 'sec': ename, 'q': picks[0]['q'], 'filed': picks[0]['filed'], 'form': picks[0]['form'],
                     'qPrev': picks[1]['q'] if len(picks) > 1 else None,
                     'filedPrev': picks[1]['filed'] if len(picks) > 1 else None, 'acc': accs})
        prof.update(res)
        out_f.append(prof)
        fresh += 1
        log(f'   {len(res["h"])} Top-Positionen, Wert {total / 1e9:.1f} Mrd. $, '
            f'neu {res["cnt"]["N"]}, auf {res["cnt"]["A"]}, red {res["cnt"]["R"]}, verkauft {res["cnt"]["V"]}')

    if not fresh:
        if blocked or not out_f:
            log('Keine neuen 13F-Daten geladen.' + (' Die bisherige Datei bleibt.' if OUT.exists() else ''))
            if not OUT.exists():
                OUT.write_text(json.dumps({'generated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                                           'filers': [], 'err': 'SEC nicht erreichbar'}, ensure_ascii=False), encoding='utf-8')
            return 0
        log('Alle Häuser unverändert.')

    # Namen zusammenführen (neu geladene plus übernommene) und Ticker / Watchlist zuordnen
    sec = {}
    for c, v in prev_sec.items():
        sec[c] = {'n': v.get('n', ''), 'k': v.get('k', '')}
        if v.get('t'):
            sec[c]['t'] = v['t']
    for c, v in names.items():
        sec.setdefault(c, {}).update(v)
    for c, v in sec.items():
        t, w = map_name(v['n'], tick_map or {}, wl_name, wl_tick)
        if t:
            v['t'] = t
        elif tick_map and 't' in v:
            v.pop('t')
        if w:
            v['w'] = w
        else:
            v.pop('w', None)
    wl_of = lambda c: (sec.get(c) or {}).get('w')  # noqa: E731
    for f in out_f:
        if '_rows' in f:
            f['wl'] = watch_view(f.pop('_rows'), f.pop('_total'), wl_of, f.pop('_hasPrev'))

    def key_of(c):
        v = sec.get(c) or {}
        return v.get('w') or v.get('t') or c

    q = most_common_q(out_f)
    together = consensus(out_f, key_of, q)
    wlx = watch_cross(out_f, wl_names)

    used = set()
    for f in out_f:
        for lst in ('h', 'buys', 'sells'):
            used.update(r['c'] for r in f.get(lst, []))
        for side in ('b', 's'):
            used.update(r[0] for r in (f.get('mv') or {}).get(side, []))
    sec = {c: v for c, v in sec.items() if c in used}
    for v in sec.values():
        v['n'] = nice_name(v['n'])

    order = {f['id']: i for i, f in enumerate(FILERS)}
    out_f.sort(key=lambda f: order.get(f['id'], 99))
    data = {
        'generated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'q': q, 'wlSig': wl_sig, 'filers': out_f, 'together': together, 'watch': wlx, 'sec': sec,
        'wlNames': {w: wl_names[w] for w in {v.get('w') for v in sec.values()} if w in wl_names},
    }
    if blocked:
        data['note'] = 'Ein Teil der Häuser konnte nicht neu geladen werden.'
    txt = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    OUT.write_text(txt, encoding='utf-8')
    log(f'copytrading.json: {len(out_f)} Häuser ({fresh} neu, {kept} übernommen), {len(txt) / 1024:.0f} KB')
    return 0


SMALL = {'AND', 'OF', 'THE', 'FOR', 'IN', 'ON', 'DE'}
KEEP_UP = {'ETF', 'ETFS', 'USA', 'US', 'SPDR', 'NV', 'SA', 'AG', 'PLC', 'ADR', 'ADS', 'LP', 'LLC', 'II', 'III', 'REIT', 'AMD', 'IBM',
           'ASML', 'SAP', 'UBS', 'HSBC', 'TSMC', 'NXP', 'AT&T', 'MSCI', 'S&P', 'QQQ', 'TR', 'NYSE', 'CVS', 'UPS', 'PNC', 'KLA',
           'BHP', 'ICICI', 'HDFC', 'JD', 'JD.COM', 'PDD', 'BYD', 'CME', 'CSX', 'ADP', 'EOG', 'AES', 'RTX', 'DR', 'GE', 'HP', 'AI'}


def nice_name(n):
    """«NVIDIA CORPORATION» -> «Nvidia Corporation», Abkürzungen bleiben gross."""
    n = str(n or '').strip()
    if not n or n != n.upper():
        return n
    out = []
    for i, w in enumerate(n.split()):
        if w in KEEP_UP or (len(w) <= 3 and not re.search(r'[AEIOUY]', w)) or re.search(r'\d', w):
            out.append(w)
        elif i and w in SMALL:
            out.append(w.lower())
        else:
            out.append('-'.join(p[:1] + p[1:].lower() for p in w.split('-')))
    return ' '.join(out)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:  # noqa: BLE001 – darf den Workflow nicht stoppen
        log(f'Unerwarteter Fehler, bisherige Daten bleiben: {e!r}')
        sys.exit(0)
