# SimpleWindRouting

Kostenloses Windrouting für Segler als Web-App, ohne Konto. Schnellste Route aus Polar, Wind, Wellen und Strömung, mehrere Wettermodelle im Vergleich. GPX-Import und -Export, z. B. für Orca und Navionics. Beachtet Verkehrstrennung und Sperrzonen (Beta). Europas Küsten. Nur zur Planung, nicht zur Navigation! (Entwickelt mit Claude)

**App öffnen: https://joerguhde.github.io/SimpleWindRouting/**

Windrouting berechnet grobe Routenvorschläge und Fahrzeiten für Segelboote. Die App läuft im Browser, ist für das iPad gemacht und braucht kein Konto.

> [!WARNING]
> **Die App kennt keine Tiefen, Gefahrenstellen, Fahrwasser, Tonnen und Brückenhöhen. Nur zur Planung, nicht zur Navigation verwenden!**
> Verkehrstrennungsgebiete und Sperrzonen beachtet sie (Beta), aber nach unvollständigen, nicht amtlichen Daten. Prüfe jede Route auf amtlichen Seekarten.

![Drei Routen von Paros nach Lavrio](bild.png)

*Beispiel mit erfundenem Wetter und vereinfachter Karte.*

## Benutzen

1. **Boot:** Polar laden, Wasserlinienlänge eintragen, die übrigen Werte bei Bedarf anpassen. Quellen für Polaren stehen in der App hinter dem „i“.
2. **Track:** GPX importieren, zum Beispiel aus Orca. Überflüssige Wegpunkte löschst du in der Liste. Zum Verschieben hältst du einen Punkt auf der Karte etwa eine halbe Sekunde und ziehst ihn.
3. **Windrouting:** Abfahrt wählen, Routing starten, Wind laden.
4. **Export:** Das Rechteck mit dem Pfeil gibt die Route eines Modells als GPX weiter, zum Beispiel an Orca oder Navionics.

Auf der Karte holt „Alles zeigen“ den Track und alle eingeblendeten Routen ins Bild, „Mein Standort“ springt einmal zu deiner Position. Boot, Track und die ganze Leiste lassen sich einklappen. Was noch fehlt, ist orange. Mehr steht in der App unter „Hilfe“. Für den Home-Bildschirm: in Safari „Teilen“, dann „Zum Home-Bildschirm“.

**Gebiet:** Europas Küsten von den Kanaren und Madeira bis Zypern und zur Türkei, dazu Schwarzes Meer, Atlantik, Britische Inseln, Nordsee, Ostsee und Norwegen bis Tromsø. Azoren, Island und das östliche Schwarze Meer fehlen. Solange kein Track geladen ist, schraffiert die Karte alles, wofür Daten fehlen.

**Gezeitenreviere:** Die App kennt nur die Küstenlinie bei Hochwasser. Routen können über Watt führen. Es hilft, Wegpunkte ins Fahrwasser zu ziehen.

## Wie die App rechnet

- **Wind:** Je nach Gebiet zwei bis fünf Modelle. Jedes ergibt eine eigene Route. Gerechnet wird in der Reihenfolge der Tabelle: erst das lokale Spezialmodell, dann vom feinsten zum gröbsten Raster. Ein Tipp auf eine Route zeigt ihren Wind. Die fünf Linienfarben sind auch bei Rot-Grün-Schwäche zu unterscheiden. Modelle mit gleicher Farbe gelten nie im selben Gebiet. Der importierte Track ist dünn und schwarz.

  | Modell | Raster | Gebiet |
  |---|---|---|
  | POSEIDON | 5,5 km | Griechenland, Ägäis, Marmarameer, gut vier Tage, ohne Böen |
  | AEMET | 2,5 km | Kanaren, zwei Tage |
  | MET Nordic | 1 km | Norwegen, nördliche Ostsee |
  | ICON-2I | 2 km | rund um Italien, Adria |
  | HARMONIE (DMI) | 2 km | Biskaya, Kanal, Britische Inseln, Nordsee, Ostsee |
  | AROME | 2,5 km | Portugal bis Kanal, südliche Nordsee, westliches Mittelmeer, westliche Ostsee |
  | ICON-EU | 6,5 km | überall außer Kanaren und Madeira |
  | ECMWF | 9 km | überall |
  | ARPEGE | 11 km | überall |

- **Weg:** Suche nach der schnellsten Route auf einem Gitter, das an Start und Ziel feiner wird. Die Küste wird möglichst mit 0,3 sm Abstand umfahren. Knicke werden danach zu Kurven gerundet, wo das keine Zeit kostet. Wenden und Halsen bleiben Knicke.
- **Fahrt:** Polar mal eingestellte Leistung (Standard 90 %), in der astronomischen Nacht zusätzlich mal Nachtleistung.
- **Manöver:** Wende und Halse kosten je 60 Sekunden. Die Route darf um den eingestellten Prozentsatz länger dauern (Standard 3 %), wenn dadurch Manöver wegfallen. Auf der Karte ist eine Wende ein Kegel, eine Halse ein Punkt.
- **Wellen und Strömung** kommen für alle Routen von Météo-France, über Open-Meteo.
- **Wellen:** Windsee und Dünung bremsen je nach Höhe, Periode, Richtung und Wasserlinienlänge. Das ist eine Näherung.
- **Engstellen:** Wo das Gitter zu grob ist, legt die App erst einen feinen Weg durchs Fahrwasser. Kreuzen zählt dort pauschal.
- **Strömung:** schiebt, bremst oder versetzt das Boot. Der Vorhaltewinkel ist eingerechnet. Gezeitenstrom ist enthalten, im 8-km-Raster aber geglättet.
- **Reffs:** Ab einstellbarem wahrem Wind (Standard 15 und 20 kn) zeigt die Route das 1. Reff mit einem und das 2. Reff mit zwei weißen Querstrichen. Ausgerefft wird erst 2 kn darunter, Pausen unter 30 Minuten bleiben gerefft. Das ist nur eine Anzeige, Route und Fahrzeit ändern sich nicht.
- **Motor:** auf der Karte dünn gepunktet. Er geht an, wenn die Fahrt unter Segeln länger als eingestellt unter der Grenze liegt.

## Bitte sparsam laden

Die Wetterdaten kommen kostenlos von [Open-Meteo](https://open-meteo.com/) und sind nur für nicht kommerzielle Nutzung frei. Erlaubt sind 10.000 Abfragen am Tag. Einmal Laden braucht bis zu 570, das reicht für rund 17 Ladungen je Internetanschluss.

## AEMET-Wind für die Kanaren

Open-Meteo hat für die Kanaren kein feines Modell. Darum bereitet dieses Repository die Daten von [AEMET](https://www.aemet.es/es/eltiempo/prediccion/modelosnumericos/harmonie_arome) (HARMONIE-AROME, 2,5 km) selbst auf.

**So läuft der Import**

1. Eine GitHub Action (`.github/workflows/aemet.yml`) schaut alle zwei Stunden nach, ob AEMET einen neuen Lauf hat. Dafür liest sie nur den Anfang des Pakets.
2. Bei einem neuen Lauf lädt sie das Paket (rund 9 MB) und startet `aemet/kanaren.py`.
3. Das Skript liest für jede Stunde drei Dateien: Windstärke (`_32.tif`), Böen (`_228.tif`) und Windrichtung (`direcc_viento_33.geojson`).
4. Das Ergebnis `kanaren.json` ersetzt die alte Datei im Zweig `daten`. Der Zweig enthält immer nur den letzten Stand.
5. Die App lädt diese Datei mit „Wind laden“, wenn die Route in das Gebiet 26,4° bis 30,6° N und 19,6° bis 12° W passt.

**So werden aus Farben Werte**

- Windstärke und Böen veröffentlicht AEMET als Bilder in Farbstufen von 10 km/h. Die Farbskala steht in jeder Datei und wird von dort gelesen.
- Jeder Bildpunkt bekommt erst seine Stufe. Danach wird der Verlauf geglättet, ohne dass ein Wert seine Stufe verlässt.
- Im Test mit nachgestellten Feldern lag der Fehler im Mittel bei rund 0,5 kn, in 95 % der Fälle unter 1,5 kn. Starkwind wurde im Schnitt 0,8 kn zu niedrig geschätzt.
- Die Windrichtung liegt im Raster von 0,2° vor und wird dazwischen interpoliert.

**Wenn etwas nicht klappt**

- Ändert AEMET Farben, Raster oder Dateinamen, bricht das Skript mit einer Meldung ab, statt falsche Werte zu liefern. Zu sehen ist das unter „Actions“.
- Endet die letzte Datei in weniger als sechs Stunden, lässt die App das Modell weg.
- Von Hand starten: „Actions“, „AEMET-Wind für die Kanaren“, „Run workflow“.
- GitHub kann Zeitpläne in Repositories abschalten, in denen 60 Tage nichts passiert. Unter „Actions“ lässt sich der Plan wieder einschalten.

In einer eigenen Kopie muss die Adresse der Datei in `routing.js` (Eintrag `aemet_canarias`) auf das eigene Repository zeigen. Quelle der Daten: © AEMET.

## POSEIDON-Wind für Griechenland

Jeder Browser lädt den Ausschnitt um die Route selbst vom [Datenserver](https://poseidonlas.ath.hcmr.gr/thredds/las/forecast/forecast.html) des HCMR, dieses Repository enthält keine Kopie. Die Daten sind laut [Nutzungsbedingungen](https://poseidon.hcmr.gr/terms-use-disclaimer) nur für den persönlichen Gebrauch.

- Die Funktion `loadTurned` in `routing.js` holt den Wind über OPeNDAP und rechnet ihn vom gedrehten Gitter (Mitte 40° N, 14° O) auf ein normales um. Zwischen den Werten alle drei Stunden wird gleichmäßig interpoliert.
- Der Wind ist auf das gedrehte Gitter bezogen, obwohl die Beschreibung in der Datei „east-west“ und „north-south“ nennt. Darauf deuten auch die CF-Namen `x_wind` und `y_wind` hin (Komponenten entlang der Gitterachsen). Die App dreht ihn auf Nord zurück. Geprüft ist das an 12 Tagen von März bis Dezember 2026 gegen NOAA GFS: Die Abweichung der Richtung folgt dem Gitterwinkel mit Steigung 0,88 ± 0,08 (0 = kein Zusammenhang, 1 = genau die Drehung). Gegen MET Norway ergibt die laufende Vorhersage dasselbe Bild. Eine Bestätigung des HCMR gibt es nicht.
- Antwortet der Server nicht oder endet die Vorhersage in weniger als sechs Stunden, lässt die App das Modell weg.

## Verkehrstrennung und Sperrzonen (Beta)

Zwei Haken unten in der Leiste blenden Verkehrstrennungsgebiete und Sperrzonen auf der Karte ein, und das Routing beachtet sie dann. Beide sind voreingestellt. Ohne Haken führt die Route hindurch. Die Daten sind nicht amtlich, können fehlen, falsch oder veraltet sein.

- Quelle ist OpenStreetMap (`seamark:type`). Eine GitHub Action (`.github/workflows/zonen.yml`) holt die Einträge einmal im Monat über Overpass, `zonen/zonen.py` bereitet sie auf.
- Das Ergebnis `zonen.json` liegt im Zweig `zonen`, immer nur der letzte Stand. Die App lädt es erst, wenn ein Haken gesetzt ist.
- **Einbahnwege** und Trennzonen quert die Route nur mit dem Bug höchstens 10° neben der Senkrechten (KVR Regel 10 verlangt „möglichst“ den rechten Winkel, die 10° sind eine eigene Festlegung). Strömung ist eingerechnet, Abdrift nicht. Ist das Boot dort unter Segeln zu langsam, läuft gleich der Motor. Sonst führt die Route außen herum. Längs fährt sie nie, darum gibt es zum Beispiel durch die Straße von Messina mit Haken keine Route.
- **Sperrzonen** umfährt die Route wie Land, zeitweise nur, wenn sie in die Woche ab der Abfahrt fallen. Eine Zone, in der ein Wegpunkt liegt, wird nicht beachtet, mit Hinweis.
- Die Flächen der Einbahnwege berechnet das Skript aus Pfeillinie, Grenzen und Trennzone (`ways` in der Datei). Fehlen Grenzen und Trennzone, beachtet das Routing den Weg nicht.
- Als Sperrzone zählt nur, was als „Einfahrt verboten“ eingetragen ist. Anker- und Fischverbote, eingeschränkte Einfahrt, Einträge an Land und laut Eintrag abgelaufene Gebiete fallen weg.
- Fehlt an einem Einbahnweg die Außengrenze, berechnet das Skript sie: Abstand vom Rand der Trennzone zu den Pfeilen, noch einmal nach außen abgetragen, plus 30 % (mindestens 0,2 sm). In der Prüfung an 281 Wegen mit bekannter Außengrenze lagen damit 97 % der Messpunkte auf oder außerhalb der eingetragenen Grenze, im Mittel 0,32 sm zu weit. Fehlt auch die Trennzone, wird nichts berechnet. Die Karte zeigt berechnete Grenzen gepunktet.
- Kommen auffällig wenige Einträge an, bricht das Skript ab und der alte Stand bleibt.

## Eigene Kopie

Für die normale Nutzung ist das nicht nötig: Jeder Browser lädt das Wetter selbst, eine Kopie erhöht das Limit also nicht. Sinnvoll ist sie, wenn du etwas ändern willst oder die App in einer größeren Gruppe einsetzt.

1. Dieses Repository auf GitHub forken.
2. Unter „Settings“, „Pages“ den Branch `main` auswählen.
3. In `kontakt.html` deinen eigenen Kontakt eintragen. Die E-Mail-Adresse steht dort rückwärts und Base64-kodiert im Skript.

Es gibt keinen Build-Schritt. `index.html` ist die Oberfläche, `routing.js` der Rechenkern, `land/` enthält die Küstendaten.

Tests liegen in `test/` und brauchen Node und Python. Einmal dort `npm install` und `npx playwright install chromium`, danach zum Beispiel `node test/test.js`. Die Stufen stehen am Anfang der Datei. Die App lädt den Ordner nicht.

Regeln und Aufbau für die Arbeit mit Claude stehen in `CLAUDE.md`, geplante Verbesserungen in den [Issues](https://github.com/joerguhde/SimpleWindRouting/issues).

**Versionen:** Die Nummer hinter `routing.js?v=` in `index.html` ist die Version der App und steigt bei jeder Veröffentlichung. Danach kommt die Kennung dieses Commits als `STAND` in `index.html`, in einem zweiten Commit. Die Feedback-Mail aus der App nennt die Version und verlinkt den Stand. In der App steht die Version in der Hilfe unter „Über die App“.

## Feedback

SimpleWindRouting ist ein privates Projekt. Über Verbesserungswünsche, Anregungen und Fehlerbeschreibungen freue ich mich sehr. Die E-Mail-Adresse steht auf der [Kontaktseite](https://joerguhde.github.io/SimpleWindRouting/kontakt.html). Bei Fehlern helfen Strecke, Abfahrt, Gerät und ein Bildschirmfoto.

## ❤️ Gefällt dir die App?

Dann spendier mir gerne einen Kaffee! ☕ Ich freue mich über jede Tasse, sie hält mich beim Programmieren wach. Die App ist kostenlos, der Kaffee ist freiwillig.

**[Kaffee spendieren mit PayPal](https://www.paypal.me/JoergUhde73)**, oder scannen:

<img src="paypal.png" width="160" alt="QR-Code für PayPal">

Danke dir, und immer eine Handbreit Wasser unterm Kiel! ⛵💙

## Lizenz und Quellen

- Code: [MIT](LICENSE)
- Küstendaten in `land/`: © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (simplified, via the roaring-landmask package). Sie fallen nicht unter die MIT-Lizenz.
- Verkehrstrennung und Sperrzonen im Zweig `zonen`: © OpenStreetMap contributors, ODbL 1.0
- Wetter: [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0
- Karte: OpenStreetMap, OpenSeaMap, [Leaflet](https://leafletjs.com/)

Kontakt und Datenschutz: [auf der Kontaktseite der App](https://joerguhde.github.io/SimpleWindRouting/kontakt.html)
