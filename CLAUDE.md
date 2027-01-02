# SimpleWindRouting: Einstieg für Claude

Schlanke, kostenlose Windrouting-Web-App fürs iPad, Ergänzung zu Orca. Live: https://joerguhde.github.io/SimpleWindRouting/

**Zuerst lesen:** `README.md` beschreibt, wie die App rechnet und woher die Daten kommen. Geplantes steht im Sammel-Issue „Backlog“ (#22), das oberste Unter-Issue kommt als Nächstes dran. Danach auf den Auftrag warten.

Diese Datei ist öffentlich. Hier steht nur, was dauerhaft gilt. Kein Versionsstand, keine Aufgabenliste, nichts Privates.

## Arbeitsregeln

- Deutsch, per Du, kurz und am iPad gut lesbar.
- App schlank halten. Nichts einbauen, was nicht besprochen ist. Ideen nur vorschlagen.
- Neue Funktionen: erst Bewertung oder Plan, bei Optik ein Mock-up, dann Freigabe abwarten.
- Nach der Freigabe einbauen, testen, direkt auf `main` veröffentlichen.
- Beim Umsetzen jeden Schritt einzeln melden: Einbauen, Testen, Commit, Hochladen, Live-Prüfung. Vorher kurz sagen, was passiert und wie lange es etwa dauert, danach das Ergebnis. Warten, Probleme mit Ursache und Abweichungen vom Besprochenen sofort nennen.
- README, Hilfe (`#guide`) und Info-Texte (`HELP`) immer gleich mit anpassen.
- Erledigte Issues mit kurzem Kommentar schließen (Version nennen). Neue Issues nur nach Auftrag.
- Backlog (#22) und „Offene Tests“ (#23) sind Sammel-Issues, ihre Unter-Issues stehen in der Reihenfolge der Abarbeitung. Keine Nummern in die Titel schreiben. Umsortieren nur nach Auftrag: `PATCH /repos/{owner}/{repo}/issues/{nr}/sub_issues/priority` mit `sub_issue_id` und `after_id` oder `before_id` (interne IDs, nicht die Issue-Nummern).
- Neue Ideen bekommen das Kennzeichen „Inbox“. Nach der Priorisierung kommen sie an ihre Stelle im Backlog, „Inbox“ fällt weg. Neue Live-Tests gehören unter #23. Alles zu Aussehen und Bedienoberfläche trägt „GUI“.
- Öffentlich stehen dürfen nur Kontakt und PayPal-Link, wie sie in `kontakt.html` und `README.md` stehen. Keine weiteren privaten Daten, auch nicht in Issues und Commits.
- Zweige `daten` (AEMET-Wind) und `zonen` (Verkehrstrennung, Sperrzonen) nie löschen, die App lädt daraus. Andere Zweige löscht der Besitzer selbst.

## Aufbau

Reines HTML und JavaScript ohne Build, Karte mit Leaflet.

| Datei | Inhalt |
|---|---|
| `index.html` | Oberfläche: Sektionen `#boat`, `#track`, `#routing`, Hilfe, Karte, Export |
| `routing.js` | Rechenkern, global als `Routing` |
| `kontakt.html` | Kontakt und Datenschutz |
| `land/` | Küstenkacheln, ein Grad je Datei |
| `aemet/`, `zonen/` | Python-Skripte der beiden GitHub Actions |
| `test/` | Tests mit Node, Playwright und Python |
| `projekt/` | Konzepte und Entwürfe, gehört nicht zur App. `design-dossier/` zu #20 |

**Wichtige Funktionen in `routing.js`:** `MODELS` und `modelsFor` (Wettermodelle), `loadWind`, `loadFile` (AEMET), `loadTurned` (POSEIDON), `loadMarine` (Wellen, Strömung), `plan` (Strecke vorbereiten), `sail` (rechnen), `search` (A*), `polish` (glätten), `bend` (Kurven), `thread` (Engstellen), `makeSailor` (Zeitrechnung), `makeRules`, `lanesOn`, `banned` (Zonen), `reefs`.

**In `index.html`:** `draw` (Track), `sailAll` (Modelle rechnen und zeichnen), `drawBarbs` (Windpfeile), `showZones`, `share` (GPX-Export), `mark` (fehlende Angaben orange).

## Testen

Einmal in `test/`: `npm install` und `npx playwright install chromium`.

- `node test/test.js`: schnell, Text und Optik
- `node test/test.js bedienung`: dazu Knöpfe und Wegpunkte
- `node test/test.js voll`: nach jeder Änderung an `routing.js`
- `node test/test.js neu`: Sollwerte neu schreiben, nur wenn sich Routen ändern sollen

Das Wetter in den Tests ist erfunden. Bilder in `test/bilder` ansehen, nicht nur auf „ok“ achten.

## Veröffentlichen

1. Nummer hinter `routing.js?v=` in `index.html` erhöhen.
2. Commit „vN: Was sich ändert“.
3. Kurze Kennung dieses Commits als `STAND` in `index.html` eintragen, zweiter Commit „vN: Stand … eingetragen“.
4. Testen, `main` pushen. GitHub Pages braucht rund 90 Sekunden. Danach live nachsehen.

Nur README, Tests oder diese Datei geändert: keine neue Nummer nötig. Für Versionen gibt es keine Git-Tags.

## Stolpersteine

- Gerechnet wird in Mercator-Grad, nicht in Breitengrad. `my` und `latOf` rechnen um.
- POSEIDON liefert den Wind auf ein gedrehtes Gitter bezogen. `loadTurned` dreht ihn zurück, das ist geprüft (README).
- POSEIDON-Daten nur je Browser direkt vom HCMR laden, keine Kopie ins Repository legen.
- Open-Meteo hat ein Tageslimit je Internetanschluss. Beim Testen sparsam laden.
- Wetterserver und github.io können aus der Shell gesperrt sein. Dann live im Browser prüfen.
- Ein neues Icon erscheint auf dem iPad erst, wenn die App vom Home-Bildschirm gelöscht und neu hinzugefügt wird. Dabei gehen dort gespeicherte Polar und Track verloren.
- Farben, Zeichen und Abstände müssen auf hellem Wasser und bei Rot-Grün-Schwäche lesbar sein.
