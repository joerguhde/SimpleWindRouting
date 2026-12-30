# SimpleWindRouting

Simple wind routing web app in addition to a navigation app like Orca or Navigon (Developed by Claude)

**App öffnen: https://joerguhde.github.io/SimpleWindRouting/**

Windrouting berechnet grobe Routenvorschläge und Fahrzeiten für Segelboote. Die App läuft im Browser, ist für das iPad gemacht und braucht kein Konto.

> **Nicht zum Navigieren.** Tiefen, trockenfallendes Watt, Hindernisse und Sperrgebiete sind nicht berücksichtigt. Prüfe jede Route auf einer Seekarte.

![Drei Routen von Paros nach Lavrio](bild.png)

*Beispiel mit erfundenem Wetter und vereinfachter Karte.*

## Benutzen

1. Route als GPX öffnen, zum Beispiel aus Orca exportiert. Überflüssige Wegpunkte löschst du in der Liste. Zum Verschieben hältst du einen Punkt auf der Karte etwa eine halbe Sekunde und ziehst ihn.
2. Polar des Boots öffnen. Quellen stehen in der App hinter dem „i“.
3. Wasserlinienlänge eintragen, die übrigen Werte bei Bedarf anpassen.
4. Abfahrt wählen, Routing starten, Wind laden.

Was noch fehlt, ist orange. Mehr steht in der App unter „Hilfe“. Für den Home-Bildschirm: in Safari „Teilen“, dann „Zum Home-Bildschirm“.

**Gebiet:** Europas Küsten von den Kanaren und Madeira bis Zypern und zur Türkei, dazu Schwarzes Meer, Atlantik, Britische Inseln, Nordsee, Ostsee und Norwegen bis Tromsø. Azoren und Island fehlen.

**Gezeitenreviere:** Die App kennt nur die Küstenlinie bei Hochwasser. Routen können über Watt führen. Es hilft, Wegpunkte ins Fahrwasser zu ziehen.

## Wie die App rechnet

- **Wind:** Je nach Gebiet zwei bis fünf Modelle. Jedes ergibt eine eigene Route.

  | Modell | Raster | Gebiet |
  |---|---|---|
  | ECMWF | 9 km | überall |
  | ARPEGE | 11 km | überall |
  | ICON-EU | 6,5 km | überall außer Kanaren und Madeira |
  | AROME | 2,5 km | Portugal bis Kanal, südliche Nordsee, westliches Mittelmeer, westliche Ostsee |
  | ICON-2I | 2 km | rund um Italien, Adria |
  | HARMONIE (DMI) | 2 km | Biskaya, Kanal, Britische Inseln, Nordsee, Ostsee |
  | MET Nordic | 1 km | Norwegen, nördliche Ostsee |

- **Weg:** Suche nach der schnellsten Route auf einem Gitter, das an Start und Ziel feiner wird. Die Küste wird möglichst mit 0,3 sm Abstand umfahren. Knicke werden danach zu Kurven gerundet, wo das keine Zeit kostet. Wenden und Halsen bleiben Knicke.
- **Fahrt:** Polar mal eingestellte Leistung, in der astronomischen Nacht zusätzlich mal Nachtleistung.
- **Manöver:** Wende und Halse kosten je 60 Sekunden. Die Route darf um den eingestellten Prozentsatz länger dauern (Standard 3 %), wenn dadurch Manöver wegfallen. Auf der Karte ist eine Wende ein Kegel, eine Halse ein Punkt.
- **Wellen:** Windsee und Dünung bremsen je nach Höhe, Periode, Richtung und Wasserlinienlänge. Das ist eine Näherung.
- **Engstellen:** Wo das Gitter zu grob ist, legt die App erst einen feinen Weg durchs Fahrwasser. Kreuzen zählt dort pauschal.
- **Strömung:** schiebt, bremst oder versetzt das Boot. Der Vorhaltewinkel ist eingerechnet. Gezeitenstrom ist enthalten, im 8-km-Raster aber geglättet.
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
