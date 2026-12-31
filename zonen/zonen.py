"""Verkehrstrennungsgebiete und Sperrzonen aus OpenStreetMap als kleine Datei für die App.

Aufruf: python zonen.py roh ROH.json          holt die Rohdaten über Overpass
        python zonen.py bauen ROH.json ZIEL.json   macht daraus die Datei für die App"""
import json, sys, time, urllib.parse, urllib.request

SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
AGENT = {'User-Agent': 'SimpleWindRouting (https://github.com/joerguhde/SimpleWindRouting)'}
BOX = '27,-19,71,37'                           # Süd, West, Nord, Ost: wie die Küstendaten
QUERY = f'''[out:json][timeout:240][bbox:{BOX}];
(wr["seamark:type"~"^(separation_|inshore_traffic_zone|precautionary_area|restricted_area|military_area)"];);
out tags geom;'''


def fetch():
    """Overpass ist oft voll belegt: wenige Versuche mit langen Pausen"""
    for attempt in range(4):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, urllib.parse.urlencode({'data': QUERY}).encode(), AGENT)
                with urllib.request.urlopen(req, timeout=300) as r: data = json.load(r)
                if data.get('remark'): raise RuntimeError(data['remark'])
                if len(data['elements']) < 200: raise RuntimeError('nur %d Einträge' % len(data['elements']))
                return data
            except Exception as err: print(url, err, file=sys.stderr)
        time.sleep(90 * (attempt + 1))
    raise SystemExit('Overpass nicht erreichbar')


if __name__ == '__main__':
    if sys.argv[1] == 'roh': json.dump(fetch(), open(sys.argv[2], 'w'), separators=(',', ':'))
