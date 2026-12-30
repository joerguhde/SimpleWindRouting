"""Wind von AEMET (HARMONIE-AROME, 2,5 km) für die Kanaren als kleine Datei für die App.

AEMET veröffentlicht je Stunde ein Bild mit Farbstufen von 10 km/h. Die Farbskala steht in jeder Datei.
Hier wird aus jeder Farbe ihre Stufe und daraus ein weicher Verlauf, der die Stufe nie verlässt.
Die Windrichtung liegt als eigene Datei im 0,2-Grad-Raster bei.

Aufruf: python kanaren.py ZIEL.json [VORHERIGE.json]
Ende mit Code 0 und ohne ZIEL.json heißt: Es gibt keinen neueren Lauf."""
import ast, base64, datetime as dt, io, json, math, os, re, sys, tarfile, urllib.request, zlib

URL = 'https://www.aemet.es/es/api-eltiempo/modelos/download/harmonie/CAN'
AGENT = {'User-Agent': 'SimpleWindRouting (https://github.com/joerguhde/SimpleWindRouting)'}
W, S, E, N, STEP = -19.6, 26.4, -12.0, 30.6, .025
NX, NY = round((E - W) / STEP) + 1, round((N - S) / STEP) + 1
DSTEP = .2; DNX, DNY = round((E - W) / DSTEP) + 1, round((N - S) / DSTEP) + 1
KEEP = 12                                      # so viele Stunden vor dem neuen Lauf bleiben erhalten
NAME = re.compile(r'down_(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\+00:00_(32\.tiff?|228\.tiff?|direcc_viento_33\.geojson)$')
stamp = lambda text: int(dt.datetime.fromisoformat(text).replace(tzinfo=dt.timezone.utc).timestamp())


def first_hour():
    """Erste Stunde im Paket. Liest nur dessen Anfang, damit eine Nachfrage AEMET kaum belastet."""
    with urllib.request.urlopen(urllib.request.Request(URL, headers=AGENT), timeout=60) as r:
        z, head = zlib.decompressobj(31), b''
        while len(head) < 512:
            part = r.read(8192)
            if not part: raise RuntimeError('Paket ist leer')
            head += z.decompress(part)
    hit = re.search(r'down_(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)', head[:512].decode('latin1'))
    if not hit: raise RuntimeError('Unbekannter Dateiname: ' + repr(head[:100]))
    return stamp(hit[1])


def speed(data):
    """Bild in kn, Zeile 0 im Süden"""
    import numpy as np
    from rasterio.io import MemoryFile
    from rasterio.windows import from_bounds
    from scipy.ndimage import gaussian_filter
    with MemoryFile(data) as f, f.open() as src:
        if abs(src.res[0] - STEP) > 1e-6 or src.count != 4: raise RuntimeError('Bildformat hat sich geändert: %s, %s' % (src.res, src.count))
        scale = ast.literal_eval(src.tags()['ESCALA'])['Lista RGBA']
        win = from_bounds(W - STEP / 2, S - STEP / 2, E + STEP / 2, N + STEP / 2, src.transform).round_offsets().round_lengths()
        a = src.read(window=win).astype(int)
    if a.shape != (4, NY, NX): raise RuntimeError('Ausschnitt passt nicht: %s' % (a.shape,))
    low = np.array([s['Valores'][0] for s in scale], float)
    high = np.array([s['Valores'][1] if s['Valores'][1] != '' else s['Valores'][0] + 10 for s in scale], float)
    if len(scale) < 8 or low.min() != 0 or (high <= low).any(): raise RuntimeError('Farbskala nicht verstanden')
    rgb = np.array([[int(x) for x in s['RGBA'][:3]] for s in scale])
    d = np.abs(a[:3, :, :, None] - rgb.T[:, None, None, :]).sum(0); k = d.argmin(-1)
    seen = a[3] > 0
    off = (seen & (d.min(-1) > 60)).sum() / max(1, seen.sum())
    if off > .03: raise RuntimeError('%.0f %% der Farben passen nicht zur Skala' % (off * 100))
    lo, hi = np.where(seen, low[k], 0), np.where(seen, high[k], 10)
    f = (lo + hi) / 2
    for _ in range(2): f = np.clip(gaussian_filter(f, 1.5, mode='nearest'), lo, hi)
    return f[::-1] / 1.852


def direction(data):
    """Richtung, woher der Wind kommt, in Grad. AEMET nennt, wohin er weht"""
    import numpy as np
    out = np.full((DNY, DNX), np.nan)
    for p in json.loads(data)['features']:
        lon, lat = p['geometry']['coordinates'][:2]; i, j = (lon - W) / DSTEP, (lat - S) / DSTEP
        if abs(i - round(i)) < .01 and abs(j - round(j)) < .01 and 0 <= round(i) < DNX and 0 <= round(j) < DNY:
            out[round(j), round(i)] = (p['properties']['ang_viento'] + 180) % 360
    if np.isnan(out).any(): raise RuntimeError('Windrichtung ist lückenhaft')
    return out


def build(blob, old):
    import numpy as np
    raw, packed = {}, 0
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tar:
        for m in tar:
            hit = NAME.search(m.name)
            if hit and m.isfile(): raw.setdefault(stamp(hit[1]), {})[hit[2][:2]] = tar.extractfile(m).read(); packed = max(packed, m.mtime)
    hours = sorted(t for t, v in raw.items() if len(v) == 3)
    run = hours[:1]
    for t in hours[1:]:                        # nur bis zur ersten Lücke
        if t != run[-1] + 3600: break
        run.append(t)
    if len(run) < 12: raise RuntimeError('Nur %d vollständige Stunden' % len(run))
    byte = lambda a, top: np.clip(np.round(a), 0, top).astype(np.uint8)
    parts = {'wind': [], 'gust': [], 'dir': []}
    for t in run:
        w, g = speed(raw[t]['32']), speed(raw[t]['22'])
        parts['wind'].append(byte(w * 2, 255)); parts['gust'].append(byte(np.maximum(w, g) * 2, 255)); parts['dir'].append((np.round(direction(raw[t]['di']) * 256 / 360) % 256).astype(np.uint8))
    t0 = run[0]
    # Stunden vor dem neuen Lauf aus der vorherigen Datei, sonst fehlt die Zeit bis zu seiner ersten Stunde
    if old and [old[k] for k in ('v', 'lon0', 'lat0', 'nx', 'ny')] == [1, W, S, NX, NY] and old['t0'] < t0 <= old['t0'] + old['nt'] * 3600:
        a = max(0, (t0 - old['t0']) // 3600 - KEEP); b = (t0 - old['t0']) // 3600
        for k, size in (('wind', (NY, NX)), ('gust', (NY, NX)), ('dir', (DNY, DNX))):
            parts[k] = list(np.frombuffer(base64.b64decode(old[k]), np.uint8).reshape(old['nt'], *size)[a:b]) + parts[k]
        t0 -= (b - a) * 3600
    pack = lambda k: base64.b64encode(np.stack(parts[k]).tobytes()).decode()
    return {'v': 1, 'source': '© AEMET, HARMONIE-AROME Kanaren', 'first': run[0], 'ready': int(packed), 't0': t0, 'nt': len(parts['wind']), 'lon0': W, 'lat0': S, 'step': STEP, 'nx': NX, 'ny': NY,
            'dstep': DSTEP, 'dnx': DNX, 'dny': DNY, 'wind': pack('wind'), 'gust': pack('gust'), 'dir': pack('dir')}


if __name__ == '__main__':
    old = None
    try: old = json.load(open(sys.argv[2]))
    except Exception: print('Keine vorherige Datei')
    first = first_hour()
    if old and old.get('first', 0) >= first: print('Kein neuer Lauf, erste Stunde', dt.datetime.fromtimestamp(first, dt.timezone.utc)); sys.exit()
    with urllib.request.urlopen(urllib.request.Request(URL, headers=AGENT), timeout=300) as r: blob = r.read()
    out = build(blob, old)
    json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
    print('Neu: ab', dt.datetime.fromtimestamp(out['t0'], dt.timezone.utc), out['nt'], 'Stunden', os.path.getsize(sys.argv[1]) // 1000, 'kB')
