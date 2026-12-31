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


def pack(pts, keep=False):
    out, u, v = [], 0, 0
    for x, y in pts if keep else thin(pts):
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


def local(p, o):
    """Lage in sm (Ost, Nord) um den Punkt o"""
    return (p[0] - o[0]) * 60 * math.cos(math.radians(o[1])), (p[1] - o[1]) * 60


# Fehlt am Einbahnweg die Außengrenze, wird sie berechnet: Abstand von der Trennzone zu den Pfeilen noch einmal nach außen,
# dazu ein Zuschlag, damit sie eher zu weit als zu eng liegt. Geprüft an 281 Wegen mit bekannter Außengrenze: Mit 30 %,
# mindestens 0,2 sm, liegen 97 % der Messpunkte auf oder außerhalb der eingetragenen Grenze, im Mittel 0,32 sm zu weit. Mehr Zuschlag bringt kaum etwas
EXTRA, LEAST = .3, .2


def measure(lanes, marks):
    """lanes: Punktlisten der Einbahnwege, marks: (2 Trennzone, 1 Linie, 0 Außengrenze; Punktliste).
    Ergebnis: berechnete Außengrenzen und Flächen der Einbahnwege als Streifen (Mitte, links, rechts mit gleich vielen Punkten).
    Der Streifen reicht bis zur Grenze, bei einer Trennzone etwas über deren Mitte, damit dort keine Lücke bleibt"""
    near = {}
    for m, (_, pts) in enumerate(marks):
        for i, (a, b) in enumerate(zip(pts, pts[1:])):
            n = int(max(abs(b[0] - a[0]) / .3, abs(b[1] - a[1]) / .15)) + 1
            for k in range(n + 1): near.setdefault((int((a[0] + (b[0] - a[0]) * k / n) // .3), int((a[1] + (b[1] - a[1]) * k / n) // .15)), set()).add((m, i))
    out, ways = [], []
    for lane in lanes:
        # Messpunkte alle rund 0,5 sm: (Ort, Einheitsvektor nach rechts, Streckfaktor am Knick)
        dirs = []
        for a, b in zip(lane, lane[1:]): u, v = local(b, a); l = math.hypot(u, v) or 1; dirs.append((v / l, -u / l, l))
        at = []
        for i, (a, b) in enumerate(zip(lane, lane[1:])):
            nx, ny, l = dirs[i]; n = max(1, round(l / .5))
            px, py, _ = dirs[i - 1] if i else dirs[0]; mx, my = nx + px, ny + py; h = math.hypot(mx, my) or 1
            at.append((a, (mx / h, my / h), min(2, 2 / h)))
            at += [((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), (nx, ny), 1) for k in range(1, n)]
        at.append((lane[-1], dirs[-1][:2], 1))
        found = []                                             # je Messpunkt {Seite: (Abstand, Art, Breite der Trennzone)}
        for o, n, _ in at:
            cx, cy = int(o[0] // .3), int(o[1] // .15); hit, all_ = {}, []
            for m, i in set().union(*(near.get((cx + u, cy + v), ()) for u in (-1, 0, 1) for v in (-1, 0, 1))):
                (ax, ay), (bx, by) = local(marks[m][1][i], o), local(marks[m][1][i + 1], o)
                d = n[0] * (by - ay) - n[1] * (bx - ax)
                if abs(d) < 1e-12 or not 0 <= (ax * n[1] - ay * n[0]) / d <= 1: continue
                s = (ax * (by - ay) - ay * (bx - ax)) / d
                if .02 < abs(s) < 16: all_.append((abs(s), marks[m][0], m, s > 0))
            for s, kind, m, side in sorted(all_):
                if side not in hit and s < 8: hit[side] = s, kind, next((q - s for q, _, m2, on in sorted(all_) if kind == 2 and m2 == m and on == side and q > s + .01), 0)
            found.append(hit)
        far = {True: {}, False: {}}                            # Seite: {Messpunkt: berechneter Abstand}
        for side in (True, False):                             # außen rechts der Fahrtrichtung, bei verdrehtem Pfeil links
            inner = [h[not side][0] for h in found if h.get(not side, (0, 0, 0))[1]]
            if not inner or not side and not any(h.get(True, (0, 0, 0))[1] == 2 for h in found): continue   # links nur, wenn rechts wirklich eine Trennzone liegt
            mid = sorted(inner)[len(inner) // 2]
            if any(side in h and h[side][1] == 2 and h[side][0] <= 3 * mid for h in found): continue   # dort liegt die Trennzone, also innen
            width = [h[not side][0] if h.get(not side, (0, 0, 0))[1] and h[not side][0] <= 1.5 * mid else None for h in found]
            known = [i for i, w in enumerate(width) if w]
            run = []
            for i, (o, n, k) in enumerate(at + [(None, None, None)]):
                w = None
                if o:
                    # In Lücken der Trennzone gilt das nächste Stück mit Trennzone, höchstens 10 sm entfernt
                    j = min(known, key=lambda q: abs(q - i)) if known else None
                    if j is not None and abs(j - i) <= 20: w = max(x for x in width[max(0, j - 2):j + 3] if x)
                    if w and side in found[i] and found[i][side][0] <= 3 * w: w = None   # eingetragen, das hat Vorrang
                    if w and on_land(*o): w = None
                if w:
                    far[side][i] = w + max(EXTRA * w, LEAST)
                    d = far[side][i] * k * (1 if side else -1)
                    p = o[0] + n[0] * d / 60 / math.cos(math.radians(o[1])), o[1] + n[1] * d / 60
                    if not on_land(*p): run.append(p); continue
                if len(run) > 1 and sum(math.hypot(*local(q, p)) for p, q in zip(run, run[1:])) > 1.5: out.append(run)
                run = []
        wide = {}
        for side in (True, False):
            dist = []
            for i, h in enumerate(found):
                a, b = h.get(side), h.get(not side)
                if a and not (b and a[0] > 3 * b[0]) and not (i in far[side] and a[0] > far[side][i]): dist.append(a[0] + (.6 * a[2] if a[1] == 2 else .02))
                elif i in far[side]: dist.append(far[side][i])
                else: dist.append(None)
            known = [i for i, w in enumerate(dist) if w]
            fill = lambda i: next((dist[j] for j in sorted(known, key=lambda q: abs(q - i))[:1] if abs(j - i) <= 20), None)
            # Fehlt nur diese Seite, gilt das nächste bekannte Stück, sonst der Abstand der anderen Seite
            wide[side] = [w or fill(i) or found[i].get(not side, (None,))[0] for i, w in enumerate(dist)]
        run = []
        for i, (o, n, k) in enumerate(at + [(None, None, None)]):
            if o and wide[True][i] and wide[False][i] and not on_land(*o):
                run.append((o,) + tuple((o[0] + n[0] * d / 60 / math.cos(math.radians(o[1])), o[1] + n[1] * d / 60) for d in (-wide[False][i] * k, wide[True][i] * k))); continue
            if len(run) > 1: ways.append(slim(run))
            run = []
    return out, ways


def slim(run, eps=1.5e-4):
    """Stationen eines Streifens weglassen, wenn Mitte und beide Ränder dazwischen gerade bleiben"""
    if len(run) < 3: return run
    a, b, far, at = run[0], run[-1], -1, 0
    for i, q in enumerate(run[1:-1], 1):
        ux, uy = b[0][0] - a[0][0], b[0][1] - a[0][1]; l = ux * ux + uy * uy
        t = max(0, min(1, ((q[0][0] - a[0][0]) * ux + (q[0][1] - a[0][1]) * uy) / l)) if l else 0
        d = max(math.hypot(q[k][0] - a[k][0] - t * (b[k][0] - a[k][0]), q[k][1] - a[k][1] - t * (b[k][1] - a[k][1])) for k in range(3))
        if d > far: far, at = d, i
    return [a, b] if far <= eps * 2 else slim(run[:at + 1], eps)[:-1] + slim(run[at:], eps)


def day(text):
    """'Apr 01', '--0401' und '20190501' lesen: (Jahr oder None, Monat, Tag)"""
    m = re.fullmatch(r'([A-Z][a-z]{2}) (\d\d?)', text or '')
    if m and m[1] in SHORT: return None, SHORT.index(m[1]) + 1, int(m[2])
    m = re.fullmatch(r'(--|\d{4})(\d\d)(\d\d)', text or '')
    return (None if m[1] == '--' else int(m[1]), int(m[2]), int(m[3])) if m and 1 <= int(m[2]) <= 12 else None


def build(raw, today):
    out = {'date': raw['osm3s']['timestamp_osm_base'][:10], 'lanes': [], 'edges': [], 'areas': [], 'guess': [], 'ways': [], 'stop': []}
    lanes, marks = [], []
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
            if a and b: z['s'] = [a[1] * 100 + a[2], b[1] * 100 + b[2]]   # für das Routing: Monat und Tag als Zahl
            if a and b: z['t'] = ' bis '.join('%d. %s%s' % (d, MONTHS[m - 1], ' %d' % y if y else '') for y, m, d in (a, b))
            if tag('information'): z['i'] = tag('information')[:200]
            out['stop'].append(z)
        elif kind == 'separation_lane': lanes += [p for p in g if not ashore(p)]
        if kind.startswith('separation_') and kind != 'separation_lane': marks += [({'separation_zone': 2, 'separation_boundary': 0}.get(kind, 1), p) for p in g]
        if kind == 'separation_zone': out['areas'] += [[pack(p)] for p in rings if not ashore(p)]
        elif kind in ('separation_boundary', 'separation_line', 'separation_crossing', 'separation_roundabout'): out['edges'] += [pack(p) for p in g if not ashore(p)]
    out['lanes'] = [pack(p) for p in lanes]
    edge, ways = measure(lanes, marks)
    out['guess'] = [pack(p) for p in edge]
    out['ways'] = [[pack([q[k] for q in w], True) for k in range(3)] for w in ways]
    return out


if __name__ == '__main__':
    if sys.argv[1] == 'roh': json.dump(fetch(), open(sys.argv[2], 'w'), separators=(',', ':'))
    else:
        data = build(json.load(open(sys.argv[2])), dt.date.today())
        count = {k: len(v) for k, v in data.items() if k != 'date'}; print(count)
        # Bricht eine Quelle weg, bleibt lieber der alte Stand
        if count['lanes'] < 300 or count['stop'] < 500: raise SystemExit('Zu wenige Einträge')
        json.dump(data, open(sys.argv[3], 'w'), ensure_ascii=False, separators=(',', ':'))
