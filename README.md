# Morgenbriefing

Persönliche Morgenübersicht für die Märkte USA, Schweiz, Asien, Forex, Krypto und Rohstoffe:
Börsenzeiten live in Schweizer Zeit, Earnings, Handelstage und Feiertage sowie Schlagzeilen
für heute, morgen und die nächsten 7 Tage.

## So funktioniert es

- `.github/workflows/aktualisieren.yml` läuft jeden Tag um ca. 05:15 und 12:30 (Schweizer Winterzeit).
  Man kann es unter **Actions → Morgenbriefing aktualisieren → Run workflow** auch von Hand starten.
- `scripts/build_data.py` holt die Daten und schreibt `site/data.json`.
- `site/` ist die Website, die GitHub Pages ausliefert.
- `config/watchlist.json` ist der feste Teil der Watchlist. Der adaptive Teil wird bei jedem Lauf
  aus den News und den anstehenden Earnings neu berechnet und in `data/state.json` gespeichert.

## Seiten

- `index.html` Briefing: Börsenzeiten, Earnings, Handelstage, Schlagzeilen
- `kurse.html` Kurse der Watchlist (Umschalter „Alle Titel“ zeigt alle Aktien der Datenbank), gruppiert nach Bereich › Branche › Untergruppe, mit Mini-Graph,
  Aktualität und Volatilität (je 0–100) und Detailansicht mit Chart, Analysten und Trend
- `netz.html` Zusammenhänge: Korrelationen der Wochenkurse als Netz mit Pfeilen

`scripts/build_kurse.py --basis` holt Tagesverlauf, Analystendaten und Wochenkurse (so weit zurück wie
verfügbar) für die Korrelationen. Ohne `--basis` holt es nur die aktuellen Kurse; das läuft über
`.github/workflows/kurse.yml` alle 15 Minuten.

## Keys

Die API-Keys liegen als geheime Einstellungen im Repository (**Settings → Secrets and variables → Actions**):
`FINNHUB_KEY` und `MARKETAUX_KEY`. Sie stehen nirgends im Code.
