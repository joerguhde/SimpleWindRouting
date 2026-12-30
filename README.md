# SimpleWindRouting

Simple wind routing web app in addition to a navigation app like Orca or Navigon (Developed by Claude)

**App öffnen: https://joerguhde.github.io/SimpleWindRouting/**

Windrouting berechnet grobe Routenvorschläge und Fahrzeiten für Segelboote. Die App läuft im Browser, ist für das iPad gemacht und braucht kein Konto.

> **Nicht zum Navigieren.** Tiefen, Hindernisse und Sperrgebiete sind nicht berücksichtigt. Prüfe jede Route auf einer Seekarte.

![Drei Routen von Lavrio nach Paros](bild.png)

*Beispiel mit erfundenem Wetter und vereinfachter Karte.*

## Benutzen

1. Route als GPX öffnen, zum Beispiel aus Orca exportiert.
2. Polar des Boots öffnen. Quellen stehen in der App hinter dem „i“.
3. Wasserlinienlänge eintragen, die übrigen Werte bei Bedarf anpassen.
4. Abfahrt wählen, Routing starten, Wind laden.

Was noch fehlt, ist orange. Mehr steht in der App unter „Hilfe“. Für den Home-Bildschirm: in Safari „Teilen“, dann „Zum Home-Bildschirm“.

**Gebiete:** Kanaren und das Mittelmeer etwa von Korsika und Sardinien bis Rhodos, mit Italien, Kroatien und Griechenland.

## Wie die App rechnet

- **Wind:** ICON-EU, ECMWF, ARPEGE, ICON-2I und AROME, soweit sie das Gebiet abdecken. Jedes Modell ergibt eine eigene Route.
- **Weg:** Suche nach der schnellsten Route auf einem Gitter, das an Start und Ziel feiner wird. Die Küste wird möglichst mit 0,3 sm Abstand umfahren, eine Wende oder Halse kostet 60 Sekunden.
- **Fahrt:** Polar mal eingestellte Leistung, in der astronomischen Nacht zusätzlich mal Nachtleistung.
- **Wellen:** Windsee und Dünung bremsen je nach Höhe, Periode, Richtung und Wasserlinienlänge. Das ist eine Näherung.
- **Strömung:** schiebt, bremst oder versetzt das Boot. Der Vorhaltewinkel ist eingerechnet.
- **Motor:** geht an, wenn die Fahrt unter Segeln länger als eingestellt unter der Grenze liegt.

## Bitte sparsam laden

Die Wetterdaten kommen kostenlos von [Open-Meteo](https://open-meteo.com/) und sind nur für nicht kommerzielle Nutzung frei. Erlaubt sind 10.000 Abfragen am Tag. Einmal Laden braucht bis zu 570, das reicht für rund 17 Ladungen je Internetanschluss.

## Eigene Kopie

Für die normale Nutzung ist das nicht nötig: Jeder Browser lädt das Wetter selbst, eine Kopie erhöht das Limit also nicht. Sinnvoll ist sie, wenn du etwas ändern willst oder die App in einer größeren Gruppe einsetzt.

1. Dieses Repository auf GitHub forken.
2. Unter „Settings“, „Pages“ den Branch `main` auswählen.
3. In `kontakt.html` deinen eigenen Kontakt eintragen. Die E-Mail-Adresse steht dort rückwärts und Base64-kodiert im Skript.

Es gibt keinen Build-Schritt. `index.html` ist die Oberfläche, `routing.js` der Rechenkern, `land/` enthält die Küstendaten.

## Lizenz und Quellen

- Code: [MIT](LICENSE)
- Küstendaten in `land/`: © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (simplified, via the roaring-landmask package). Sie fallen nicht unter die MIT-Lizenz.
- Wetter: [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0
- Karte: OpenStreetMap, OpenSeaMap, [Leaflet](https://leafletjs.com/)

Kontakt und Datenschutz: [auf der Kontaktseite der App](https://joerguhde.github.io/SimpleWindRouting/kontakt.html)
