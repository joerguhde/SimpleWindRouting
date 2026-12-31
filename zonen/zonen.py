"""Verkehrstrennungsgebiete und Sperrzonen aus OpenStreetMap als kleine Datei für die App.

Aufruf: python zonen.py roh ROH.json          holt die Rohdaten über Overpass
        python zonen.py bauen ROH.json ZIEL.json   macht daraus die Datei für die App"""
import datetime as dt, json, math, os, re, sys, time, urllib.parse, urllib.request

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


LAND = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'land')
FRESH = {'canal', 'river', 'stream', 'ditch', 'drain'}        # auch Grachten und Flüsse haben Einbahnwege
CLOSED = {'no_entry', 'entry_prohibited', 'no_boating'}       # nur echte Befahrensverbote, kein Anker- oder Fischverbot
KIND = {'nature_reserve': 'Naturschutz', 'bird_sanctuary': 'Vogelschutz', 'seal_sanctuary': 'Robbenschutz', 'fish_sanctuary': 'Fischschutz', 'ecological_reserve': 'Naturschutz',
        'swimming': 'Badebereich', 'military': 'Militär', 'military_area': 'Militär', 'minefield': 'Minen', 'safety': 'Sicherheitszone', 'safety_zone': 'Sicherheitszone',
        'historic_wreck': 'Historisches Wrack', 'kite_surfing': 'Kitesurfen', 'firing': 'Schießgebiet'}
MONTHS = 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split()
SHORT = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
tiles = {}


def on_land(x, y):
    """Liegt der Punkt nach den Küstendaten der App an Land? Seen und Flüsse zählen dort als Land"""
    key = math.floor(x), math.floor(y)
    if key not in tiles:
        try: rings = json.load(open(os.path.join(LAND, '%d_%d.json' % key)))
        except FileNotFoundError: rings = []
        edges = []
        for g in rings:
            u = v = 0; pts = []
            for i in range(0, len(g), 2): u += g[i]; v += g[i + 1]; pts.append((key[0] + u / 1e5, key[1] + v / 1e5))
            edges += zip(pts, pts[1:] + pts[:1])
        tiles[key] = edges
    odd = False
    for (a, b), (c, d) in tiles[key]:
        if (b > y) != (d > y) and x < a + (y - b) / (d - b) * (c - a): odd = not odd
    return odd


def ashore(pts):
    """Alle Stichproben an Land"""
    return all(on_land(*q) for q in pts[::max(1, len(pts) // 10)] + [((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)])


def thin(pts, eps=1e-4):
    """Punkte weglassen, die höchstens etwa 10 m neben der Linie liegen"""
    if len(pts) < 3: return pts
    (ax, ay), (bx, by) = pts[0], pts[-1]; far, at = -1, 0
    for i, (x, y) in enumerate(pts[1:-1], 1):
        l = (bx - ax) ** 2 + (by - ay) ** 2; t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) if l else 0
        d = math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))
        if d > far: far, at = d, i
    return [pts[0], pts[-1]] if far <= eps else thin(pts[:at + 1], eps)[:-1] + thin(pts[at:], eps)


def pack(pts):
    out, u, v = [], 0, 0
    for x, y in thin(pts):
        x, y = round(x * 1e5), round(y * 1e5); out += [x - u, y - v]; u, v = x, y
    return out


def lines(e):
    """Linien eines Eintrags; Teilstücke einer Relation werden aneinandergehängt"""
    if e['type'] == 'way': return [[(p['lon'], p['lat']) for p in e.get('geometry') or []]]
    parts, out = [[(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m['type'] == 'way' and m.get('geometry')], []
    while parts:
        ring = parts.pop()
        while ring[0] != ring[-1]:
            hit = next((i for i, q in enumerate(parts) if ring[-1] in (q[0], q[-1])), None)
            if hit is None: break
            q = parts.pop(hit); ring += (q if q[0] == ring[-1] else q[::-1])[1:]
        out.append(ring)
    return out


def day(text):
    """'Apr 01', '--0401' und '20190501' lesen: (Jahr oder None, Monat, Tag)"""
    m = re.fullmatch(r'([A-Z][a-z]{2}) (\d\d?)', text or '')
    if m and m[1] in SHORT: return None, SHORT.index(m[1]) + 1, int(m[2])
    m = re.fullmatch(r'(--|\d{4})(\d\d)(\d\d)', text or '')
    return (None if m[1] == '--' else int(m[1]), int(m[2]), int(m[3])) if m and 1 <= int(m[2]) <= 12 else None


def build(raw, today):
    out = {'date': raw['osm3s']['timestamp_osm_base'][:10], 'lanes': [], 'edges': [], 'areas': [], 'stop': []}
    for e in raw['elements']:
        t = e['tags']; kind = t['seamark:type']; g = [p for p in lines(e) if len(p) > 1]
        if t.get('waterway') in FRESH or 'CEMT' in t or not g: continue
        tag = lambda k: t.get('seamark:%s:%s' % (kind, k)) or t.get('seamark:' + k) or ''
        rings = [p for p in g if len(p) > 3 and p[0] == p[-1]]
        if kind in ('restricted_area', 'military_area'):
            if not CLOSED & set(re.split(r'\s*;\s*', tag('restriction'))) or not rings or all(map(ashore, rings)): continue
            a, b = day(tag('period_start')), day(tag('period_end'))
            if b and b[0] and dt.date(*b) < today: continue               # laut Eintrag abgelaufen
            z = {'p': [pack(p) for p in rings]}
            name = t.get('seamark:name') or tag('name') or t.get('name') or ''
            cat = [KIND[c] for c in re.split(r'\s*;\s*', tag('category')) if c in KIND]
            if name: z['n'] = name[:80]
            if cat: z['k'] = ', '.join(dict.fromkeys(cat))
            if a and b: z['t'] = ' bis '.join('%d. %s%s' % (d, MONTHS[m - 1], ' %d' % y if y else '') for y, m, d in (a, b))
            if tag('information'): z['i'] = tag('information')[:200]
            out['stop'].append(z)
        elif kind == 'separation_lane': out['lanes'] += [pack(p) for p in g if not ashore(p)]
        elif kind == 'separation_zone': out['areas'] += [[pack(p)] for p in rings if not ashore(p)]
        elif kind in ('separation_boundary', 'separation_line', 'separation_crossing', 'separation_roundabout'): out['edges'] += [pack(p) for p in g if not ashore(p)]
    return out


if __name__ == '__main__':
    if sys.argv[1] == 'roh': json.dump(fetch(), open(sys.argv[2], 'w'), separators=(',', ':'))
    else:
        data = build(json.load(open(sys.argv[2])), dt.date.today())
        count = {k: len(v) for k, v in data.items() if k != 'date'}; print(count)
        # Bricht eine Quelle weg, bleibt lieber der alte Stand
        if count['lanes'] < 300 or count['stop'] < 500: raise SystemExit('Zu wenige Einträge')
        json.dump(data, open(sys.argv[3], 'w'), ensure_ascii=False, separators=(',', ':'))
