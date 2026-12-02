"""Erzeugt config/universum.json: der Vorrat an Titeln, aus dem die Datenbank alle 5 Stunden wächst.

Quelle: FinanceDatabase (MIT-Lizenz, https://github.com/JerBouma/FinanceDatabase), Spalten Name, Branche,
Börse, Sitz (Stadt, Land) und Grössenklasse. Sitz-Koordinaten aus GeoNames (über das Paket geonamescache,
Datei cities5000.json). Läuft nur von Hand, wenn der Vorrat erneuert werden soll:

  python scripts/build_universum.py equities.bz2 cities5000.json countries.json

Aufgenommen werden Firmen aus den USA, der Schweiz und Asien (Japan, China, Hongkong, Taiwan, Südkorea,
Indien, Singapur) der Grössenklassen Mega, Large und Mid Cap, in der Schweiz auch Small Cap.
"""
import ast
import json
import re
import sys
import unicodedata
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "config" / "universum.json"
CONFIG = ROOT / "config" / "watchlist.json"

ASIA_COUNTRIES = {"Japan", "China", "Hong Kong", "Taiwan", "South Korea", "India", "Singapore", "Macau"}
ASIA_SUFFIX = r"\.(T|HK|SS|SZ|KS|KQ|TW|TWO|NS|BO|SI)$"
CAP = {"Mega Cap": "M", "Large Cap": "L", "Mid Cap": "m", "Small Cap": "s"}
CAP_ORDER = {"M": 0, "L": 1, "m": 2, "s": 3}
US_EXCH = {"NYQ", "NMS", "NGM", "NCM", "ASE", "PCX", "BTS"}

T, G, F, K, KO, I, E = "Technologie", "Gesundheit", "Finanzen", "Konsum", "Kommunikation", "Industrie", "Energie & Material"
IND = {
    "Entertainment": (KO, "Medien & Gaming"), "Media": (KO, "Medien & Gaming"),
    "Fixed & Integrated Telecom": (KO, "Telekom"), "Wireless Telecom": (KO, "Telekom"),
    "Internet Media & Services": (T, "Internet & E-Commerce"),
    "Apparel & Luxury Goods": (K, "Luxus & Mode"), "Auto Parts": (K, "Auto"), "Automobiles": (K, "Auto"),
    "Consumer Services": (K, "Freizeit & Reisen"), "Hospitality & Leisure": (K, "Freizeit & Reisen"),
    "Leisure Products": (K, "Freizeit & Reisen"), "General & Online Retail": (K, "Handel"), "Specialty Retail": (K, "Handel"),
    "Grocery & Drug Retail": (K, "Handel"), "Household Durables": (K, "Haushaltsgeräte & Wohnen"),
    "Wholesale Distributors": (I, "Handelshäuser"), "Industrial Distribution & Rental": (I, "Handelshäuser"),
    "Beverages": (K, "Lebensmittel & Haushalt"), "Food Products": (K, "Lebensmittel & Haushalt"),
    "Household Products": (K, "Lebensmittel & Haushalt"), "Personal Care": (K, "Lebensmittel & Haushalt"), "Tobacco": (K, "Tabak"),
    "Oil, Gas & Fuels": (E, "Öl & Gas"), "Oilfield Services & Equipment": (E, "Öl & Gas"),
    "Banks": (F, "Banken"), "Mortgage Finance": (F, "Banken"), "Capital Markets": (F, "Vermögensverwaltung & Holdings"),
    "Consumer Lending": (F, "Zahlungen"), "Payments & Specialty Finance": (F, "Zahlungen"), "Insurance": (F, "Versicherungen"),
    "Mortgage REITs": (F, "Immobilien"),
    "Biotechnology": (G, "Biotech"), "Pharmaceuticals": (G, "Pharma"), "Health Care Providers": (G, "Gesundheitsdienste"),
    "Health Care Technology": (G, "Medizintechnik"), "Life Science Tools": (G, "Medizintechnik"),
    "Medical Devices & Supplies": (G, "Medizintechnik"),
    "Aerospace & Defense": (I, "Luft- & Raumfahrt"), "Airlines": (I, "Logistik"), "Freight & Logistics": (I, "Logistik"),
    "Rail & Road Transport": (I, "Logistik"), "Shipping": (I, "Logistik"), "Transport Infrastructure": (I, "Logistik"),
    "Building Products": (I, "Bau & Baustoffe"), "Construction & Engineering": (I, "Bau & Baustoffe"),
    "Commercial Services": (I, "Dienstleistungen"), "Professional Services": (I, "Dienstleistungen"),
    "Conglomerates": (I, "Maschinen & Elektrotechnik"), "Electrical Equipment": (I, "Maschinen & Elektrotechnik"),
    "Machinery": (I, "Maschinen & Elektrotechnik"),
    "Computers & Hardware": (T, "Hardware & Elektronik"), "Electronic Components & Instruments": (T, "Hardware & Elektronik"),
    "Networking & Communications Equipment": (T, "Hardware & Elektronik"), "IT Services": (T, "Software & IT-Dienste"),
    "Software": (T, "Software & IT-Dienste"), "Semiconductors & Chip Equipment": (T, "Halbleiter"),
    "Building Materials": (I, "Bau & Baustoffe"), "Chemicals": (E, "Chemie"), "Mining & Metals": (E, "Bergbau"),
    "Packaging": (E, "Verpackung & Papier"), "Paper & Wood Products": (E, "Verpackung & Papier"),
}
SECTOR = {"Information Technology": T, "Health Care": G, "Financials": F, "Consumer Discretionary": K, "Consumer Staples": K,
          "Communication Services": KO, "Industrials": I, "Energy": E, "Materials": E, "Real Estate": F, "Utilities": E}
SUB_BY_SECTOR = {"Real Estate": "Immobilien", "Utilities": "Strom & Versorger"}
DEFAULT_HQ = {"us": [40.71, -74.01], "ch": [47.37, 8.54], ".T": [35.68, 139.69], ".HK": [22.28, 114.16], ".SS": [31.23, 121.47],
              ".SZ": [22.54, 114.06], ".KS": [37.57, 126.98], ".KQ": [37.57, 126.98], ".TW": [25.03, 121.57], ".TWO": [25.03, 121.57],
              ".NS": [19.08, 72.88], ".BO": [19.08, 72.88], ".SI": [1.29, 103.85]}


def norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    s = re.sub(r"\b(INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|AG|SA|NV|SE|HOLDINGS?|GROUP|THE|CLASS [A-Z]|CL [A-Z]|"
               r"KABUSHIKI KAISHA|K K|CO LTD|BHD|TBK|PCL|ASA|AB|OYJ|SPA|NEW|AND)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def main(eq_path, cities_path, countries_path):
    df = pd.read_csv(eq_path, compression="bz2" if str(eq_path).endswith("bz2") else None, low_memory=False)
    df = df[(df["delisted"].fillna(False) != True) & df["symbol"].notna() & df["name"].notna()]
    df["cap"] = df["market_cap"].map(CAP)
    df = df[df["cap"].notna()]

    def region(r):
        s = str(r["symbol"])
        if s.endswith(".SW") and r["country"] in ("Switzerland", "Liechtenstein"):
            return "ch"
        if re.search(ASIA_SUFFIX, s) and r["country"] in ASIA_COUNTRIES and r["cap"] != "s":
            return "asia"
        if "." not in s and r["country"] == "United States" and r["exchange"] in US_EXCH and r["cap"] != "s":
            return "us"
        return None

    df["m"] = df.apply(region, axis=1)
    df = df[df["m"].notna()]
    bad = r"Depositary|Preferred|Pref\b|PFD|SECS|Capital Trust|Notes|Warrant|Units?\b|Debenture|Subordinated|%|Rights|ETF|Fund\b|Trust Inc Ser"
    df = df[~df["name"].str.contains(bad, case=False, regex=True)]
    df = df[~df["symbol"].str.contains(r"\^|=|-P[A-Z]?$|-W[ST]?$|-U$", regex=True)]

    # Dubletten: gleiche ISIN (z. B. Indien .NS/.BO, Schweizer Zweitlinien) und gleicher Name (A- und H-Aktien)
    pref = {".HK": 0, ".NS": 0, ".T": 0, ".KS": 0, ".TW": 0, ".SI": 0, ".SW": 0, ".SS": 1, ".SZ": 1, ".KQ": 1, ".TWO": 1, ".BO": 2}
    df["suf"] = df["symbol"].str.extract(r"(\.[A-Z]+)$")[0].fillna("")
    df["pref"] = df["suf"].map(pref).fillna(0) + df["symbol"].str.len() / 100
    df["rank"] = df["cap"].map(CAP_ORDER)
    df = df.sort_values(["rank", "pref"])
    df["nn"] = df["name"].map(norm)
    df = df[~(df["isin"].notna() & df.duplicated("isin"))]
    df = df[~df.duplicated(["m", "nn"])]

    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    core_yq = {i.get("yq") for i in cfg["items"] if i.get("yq")} | {i["id"] for i in cfg["items"]}
    core_yq |= {y for i in cfg["items"] for y in i.get("yq_alt", [])}
    core_names = {norm(i["name"]) for i in cfg["items"]} | {norm(a) for i in cfg["items"] for a in i.get("aliases") or []}
    df = df[~df["symbol"].isin(core_yq) & ~df["nn"].isin(core_names)]
    # Gleiche Firma unter anderem Kürzel (z. B. A- statt H-Aktie): Name oder Alias der Watchlist im Namen enthalten
    core_rx = {}
    for i in cfg["items"]:
        for a in [i["name"]] + (i.get("aliases") or []):
            a = norm(a)
            if len(a) >= 5:
                core_rx.setdefault(i["market"], set()).add(a)
    rx = {m: re.compile(r"\b(" + "|".join(re.escape(a) for a in sorted(v, key=len, reverse=True)) + r")\b") for m, v in core_rx.items()}
    df = df[[not (rx.get(m) and rx[m].search(n)) for m, n in zip(df["m"], df["nn"])]]

    # Sitz-Koordinaten
    cities = json.loads(Path(cities_path).read_text(encoding="utf-8"))
    countries = json.loads(Path(countries_path).read_text(encoding="utf-8"))
    iso = {v["name"]: v["iso"] for v in countries.values()}
    iso.update({"South Korea": "KR", "Hong Kong": "HK", "Taiwan": "TW", "Macau": "MO", "United States": "US"})
    idx = {}
    for c in cities.values():
        pop = int(c.get("population") or 0)
        names = {c["name"]}
        try:
            alt = str(c.get("alternatenames") or "")
            names |= set(ast.literal_eval(alt)) if alt.startswith("[") else set()
        except Exception:
            pass
        for n in names:
            key = (c["countrycode"], norm(n))
            if key not in idx or idx[key][2] < pop:
                idx[key] = (round(float(c["latitude"]), 2), round(float(c["longitude"]), 2), pop)

    def hq(r):
        cc = iso.get(r["country"])
        city = str(r["city"] or "")
        for cand in (city, city.replace(" City", ""), city.split(",")[0], city.split("-")[0]):
            v = idx.get((cc, norm(cand)))
            if v:
                return [v[0], v[1]]
        return DEFAULT_HQ.get("us" if r["m"] == "us" else "ch" if r["m"] == "ch" else r["suf"], [0, 0])

    out = {}
    for _, r in df.iterrows():
        sec, sub = IND.get(r["industry"], (SECTOR.get(r["sector"], "Sonstige"), SUB_BY_SECTOR.get(r["sector"], "Sonstige")))
        if r["sector"] in SUB_BY_SECTOR:
            sec, sub = SECTOR[r["sector"]], SUB_BY_SECTOR[r["sector"]]
        e = {"id": r["symbol"], "n": re.sub(r",? (Inc\.?|Corporation|Corp\.?|Ltd\.?|Limited|plc|AG|SA|N\.V\.|Co\., Ltd\.)$", "", str(r["name"])).strip(),
             "s": sec, "u": sub, "cur": r["currency"] if isinstance(r["currency"], str) else None,
             "city": r["city"] if isinstance(r["city"], str) else None, "hq": hq(r), "cap": r["cap"]}
        out.setdefault(r["m"], []).append(e)
    res = {"_hinweis": "Vorrat für die wachsende Datenbank, erzeugt mit scripts/build_universum.py aus FinanceDatabase (MIT) und GeoNames. "
                       "Reihenfolge nach Grössenklasse; die genaue Auswahl trifft scripts/build_db.py nach Handelsvolumen.",
           "maerkte": {m: len(v) for m, v in out.items()}, "titel": out}
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({m: len(v) for m, v in out.items()}, f"{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(*sys.argv[1:4])
