"""Insider-Käufe und -Verkäufe (Chefs, Verwaltungsräte, Grossaktionäre) für US-Titel.

Quelle: Finnhub stock/insider-transactions (gratis, Form-4-Meldungen der SEC, nur US-Titel und ADRs).
Funktion der Person (CEO, CFO, Director …) kommt aus Yahoo (yfinance), nur für Titel mit Treffern.
Ohne FINNHUB_KEY oder bei Fehlern: Yahoo allein (Text «Purchase …»/«Sale …»).

Gezählt werden nur Käufe (Code P) und Verkäufe (Code S) an der Börse der letzten 90 Tage,
keine Optionen, Zuteilungen, Schenkungen oder Steuer-Einbehalte.

Pro Lauf höchstens INSIDER_MAX Titel (Standard 220), reihum, die am längsten nicht geprüften zuerst.
Die alte site/insider.json wird vom Workflow vorher heruntergeladen und weitergeführt.
Ausgabe: site/insider.json
"""
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import warnings

warnings.filterwarnings('ignore')  # Pandas-Hinweise aus yfinance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'site', 'insider.json')
FH_KEY = os.environ.get('FINNHUB_KEY', '')
MAX = int(os.environ.get('INSIDER_MAX') or 220)
TAGE = 90
MAX_X = 12  # gespeicherte Einzelmeldungen pro Titel


def log(*a):
    print(*a, flush=True)


def load(p, default):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


# ---------------------------------------------------------------- Titel
def titles():
    """US-Titel aus Watchlist (zuerst) und Datenbank: Liste von (id, finnhub-Kürzel, yahoo-Kürzel)."""
    out, seen = [], set()
    wl = load(os.path.join(ROOT, 'config', 'watchlist.json'), {})
    for it in wl.get('items', []):
        if it.get('market') != 'us' or not it.get('id'):
            continue
        fh = it.get('fh') or it['id']
        if fh in seen:
            continue
        seen.add(fh)
        out.append((it['id'], fh, it.get('yq') or it['id']))
    db = load(os.path.join(ROOT, 'config', 'datenbank.json'), {})
    for t in db.get('titel', []):
        i = t.get('id')
        if t.get('m') != 'us' or not i or i in seen or not re.fullmatch(r'[A-Z][A-Z0-9.\-]{0,6}', i):
            continue
        seen.add(i)
        out.append((i, i, i.replace('.', '-')))
    return out


# ---------------------------------------------------------------- Finnhub
_last = [0.0]


def fh(path, **params):
    wait = 1.05 - (time.time() - _last[0])  # gratis: 60 Abrufe pro Minute
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    params['token'] = FH_KEY
    url = 'https://finnhub.io/api/v1/' + path + '?' + urllib.parse.urlencode(params)
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'morgenbriefing/1.0'})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and i < 2:
                time.sleep(20)
                continue
            log(f'Finnhub HTTP {e.code} bei {path} {params.get("symbol")}')
            return {'_err': e.code}
        except Exception as e:
            if i < 2:
                time.sleep(3)
                continue
            log(f'Finnhub Fehler bei {params.get("symbol")}: {e}')
            return None


def from_finnhub(sym, since):
    d = fh('stock/insider-transactions', symbol=sym, **{'from': since})
    if d is None or '_err' in d:
        return None
    out = []
    for x in d.get('data') or []:
        code = x.get('transactionCode')
        if code not in ('P', 'S') or x.get('isDerivative'):
            continue
        day = x.get('transactionDate') or x.get('filingDate') or ''
        if day < since:
            continue
        sh = abs(x.get('change') or 0)
        px = x.get('transactionPrice') or 0
        if not sh:
            continue
        out.append({'d': day, 'n': (x.get('name') or '').strip(), 'c': code, 'sh': int(sh), 'px': round(px, 2) if px else None})
    return out


# ---------------------------------------------------------------- Yahoo
_yf = [None]


def yf():
    if _yf[0] is None:
        try:
            import yfinance
            _yf[0] = yfinance
        except Exception as e:
            log('yfinance fehlt:', e)
            _yf[0] = False
    return _yf[0]


def rows(df):
    try:
        return df.to_dict('records') if df is not None and not df.empty else []
    except Exception:
        return []


def yahoo_tx(yq, since):
    """Käufe/Verkäufe aus Yahoo, mit Funktion. None bei Fehler."""
    y = yf()
    if not y:
        return None
    try:
        recs = rows(y.Ticker(yq).insider_transactions)
    except Exception as e:
        log(f'Yahoo Fehler bei {yq}: {e}')
        return None
    out = []
    for r in recs:
        txt = str(r.get('Text') or '')
        tr = str(r.get('Transaction') or '')
        if re.match(r'\s*Purchase', txt) or re.match(r'\s*Purchase', tr):
            code = 'P'
        elif re.match(r'\s*Sale', txt) or re.match(r'\s*Sale', tr):
            code = 'S'
        else:
            continue
        day = r.get('Start Date')
        day = day.strftime('%Y-%m-%d') if hasattr(day, 'strftime') else str(day or '')[:10]
        if day < since:
            continue
        sh = r.get('Shares')
        try:
            sh = int(abs(float(sh)))
        except Exception:
            continue
        if not sh:
            continue
        val = r.get('Value')
        try:
            val = float(val)
            px = round(val / sh, 2) if val == val and val > 0 else None
        except Exception:
            px = None
        if px is None:
            m = re.search(r'price\s+([\d.,]+)', txt)
            if m:
                try:
                    px = float(m.group(1).replace(',', ''))
                except ValueError:
                    px = None
        out.append({'d': day, 'n': str(r.get('Insider') or '').strip(), 'r': str(r.get('Position') or '').strip(), 'c': code, 'sh': sh, 'px': px})
    return out


def toks(name):
    return {t for t in re.sub(r'[^a-z ]', ' ', name.lower()).split() if len(t) > 1}


def add_roles(tx, ytx):
    """Funktion aus den Yahoo-Meldungen über den Namen zuordnen (Finnhub: «Huang Jen Hsun», Yahoo: «HUANG JEN HSUN»)."""
    roles = []
    for y in ytx or []:
        if y.get('r'):
            roles.append((toks(y['n']), y['r']))
    for x in tx:
        t = toks(x['n'])
        best = None
        for rt, role in roles:
            k = len(t & rt)
            if k >= 2 or (k == 1 and len(t) == 1):
                best = role
                break
        if best:
            x['r'] = best


# ---------------------------------------------------------------- Rolle kürzen
ROLE = [
    (r'chief executive|\bceo\b', 'CEO'), (r'chief financial|\bcfo\b', 'CFO'), (r'chief operating|\bcoo\b', 'COO'),
    (r'chief technology|\bcto\b', 'CTO'), (r'president', 'Präsident'), (r'chairman|chair\b', 'VR-Präsident'),
    (r'general counsel', 'Rechtschef'), (r'director', 'Verwaltungsrat'), (r'beneficial owner|10%', 'Grossaktionär'),
    (r'officer', 'Geschäftsleitung'),
]


def short_role(r):
    s = (r or '').lower()
    for pat, de in ROLE:
        if re.search(pat, s):
            return de
    return ''


def nice_name(n):
    """«HUANG JEN HSUN» -> «Huang Jen Hsun»"""
    return ' '.join(w.capitalize() if w.isupper() or w.islower() else w for w in n.split())


def summarize(tx):
    tx = sorted(tx, key=lambda x: x['d'], reverse=True)
    e = {'b': 0, 'bv': 0.0, 's': 0, 'sv': 0.0, 'bp': 0, 'sp': 0}
    buyers, sellers = set(), set()
    for x in tx:
        v = x['sh'] * (x['px'] or 0)
        if x['c'] == 'P':
            e['b'] += 1; e['bv'] += v; buyers.add(x['n'])
        else:
            e['s'] += 1; e['sv'] += v; sellers.add(x['n'])
    e['bv'], e['sv'] = round(e['bv']), round(e['sv'])
    e['bp'], e['sp'] = len(buyers), len(sellers)
    # Käufe zuerst behalten (seltener und aussagekräftiger), dann die grössten Verkäufe
    keep = [x for x in tx if x['c'] == 'P'][:MAX_X]
    rest = sorted((x for x in tx if x['c'] == 'S'), key=lambda x: -x['sh'] * (x['px'] or 0))[:max(0, MAX_X - len(keep))]
    keep = sorted(keep + rest, key=lambda x: x['d'], reverse=True)
    e['x'] = [[x['d'], nice_name(x['n']), x['rs'] if 'rs' in x else short_role(x.get('r')), x['c'], x['sh'], x['px']] for x in keep]
    e['last'] = tx[0]['d'] if tx else None
    return e


def main():
    today = dt.date.today()
    since = (today - dt.timedelta(days=TAGE)).isoformat()
    old = load(OUT, {})
    T = old.get('t') or {}
    # Meldungen älter als 90 Tage fallen weg, auch bei Titeln, die in diesem Lauf nicht drankommen
    for k, e in list(T.items()):
        if not isinstance(e, dict):
            del T[k]
            continue
        xs = [x for x in e.get('x') or [] if x[0] >= since]
        if len(xs) != len(e.get('x') or []):
            at, src = e.get('at'), e.get('q')
            e = summarize([{'d': x[0], 'n': x[1], 'rs': x[2], 'c': x[3], 'sh': x[4], 'px': x[5]} for x in xs])
            e['at'], e['q'] = at, src
            T[k] = e
    all_t = titles()
    ids = {i for i, _, _ in all_t}
    for k in list(T):
        if k not in ids:
            del T[k]
    order = sorted(all_t, key=lambda t: (T.get(t[0], {}).get('at') or ''))[:MAX]
    log(f'{len(all_t)} US-Titel, dieser Lauf: {len(order)}, Finnhub: {"ja" if FH_KEY else "nein"}')
    use_fh = bool(FH_KEY)
    n_fh = n_y = n_hit = n_fail = 0
    fails_row = 0
    for i, fsym, ysym in order:
        tx = None
        src = 'fh'
        if use_fh:
            tx = from_finnhub(fsym, since)
            if tx is None:
                fails_row += 1
                if fails_row >= 8:
                    log('Finnhub antwortet nicht (8 Fehler in Folge), weiter nur mit Yahoo.')
                    use_fh = False
            else:
                fails_row = 0
                n_fh += 1
                if tx:
                    add_roles(tx, yahoo_tx(ysym, since))
        if tx is None:
            src = 'y'
            tx = yahoo_tx(ysym, since)
            if tx is not None:
                n_y += 1
        if tx is None:
            n_fail += 1
            continue
        e = summarize(tx)
        e['at'] = today.isoformat()
        e['q'] = src
        T[i] = e
        if tx:
            n_hit += 1
    data = {
        'stand': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'tage': TAGE,
        'hinweis': 'Käufe (P) und Verkäufe (S) an der Börse laut SEC Form 4, letzte 90 Tage. x = [Datum, Name, Funktion, Code, Stück, Preis USD].',
        't': T,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    buys = sum(1 for e in T.values() if e.get('b'))
    xs = [x for e in T.values() for x in e.get('x') or []]
    log(f'Meldungen gespeichert: {len(xs)}, davon mit Funktion: {sum(1 for x in xs if x[2])}')
    for k, e in list(T.items())[:3]:
        if e.get('x'):
            log(f'  Beispiel {k}: {e["x"][0]}')
    log(f'Finnhub {n_fh}, Yahoo {n_y}, ohne Antwort {n_fail}, mit Meldungen {n_hit}. '
        f'Gesamt {len(T)} Titel, davon {buys} mit Insider-Käufen. {os.path.getsize(OUT) // 1024} KB')
    if not T:
        sys.exit(1)


if __name__ == '__main__':
    main()
