/* Rechenkern: Land, Wind, Polar und Routensuche. Keine Bedienoberfläche.
   Gerechnet wird in Mercator-Grad (x = Länge, y = my(Breite)): gerade Linien sind dort Kurse
   mit festem Winkel und entsprechen genau den Linien auf der Karte. */
const Routing = (() => {
  const RAD = Math.PI / 180;
  const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / RAD;
  const latOf = y => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;
  const nmPer = y => 60 / Math.cosh(y * RAD);               // Seemeilen je Mercator-Grad (cos(lat) = 1/cosh(y))
  const pause = () => new Promise(r => setTimeout(r));

  /* ---------- Land ----------
     Kacheln land/<lon>_<lat>.json (1 Grad): Ringe, delta-kodiert in 1e-5 Grad ab Kachelecke.
     land/index.json nennt die vorhandenen Kacheln; was dort fehlt, ist offene See */
  const AREAS = [[-19, 27, 37, 71]];
  const areaOf = pts => AREAS.find(a => pts.every(p => p.lon > a[0] && p.lon < a[2] && p.lat > a[1] && p.lat < a[3]));
  let index = null;
  const CELL = .02, tiles = new Map(), grid = new Map();
  const cellKey = (cx, cy) => (cx + 50000) * 200000 + cy + 50000;
  const loadTile = (x, y, get) => {
    const key = x + '_' + y;
    if (!tiles.has(key)) {
      if (!index) { index = get('land/index.json').then(list => new Set(list)); index.catch(() => { index = null; }); }
      const job = index.then(have => have.has(key) ? get('land/' + key + '.json') : []).then(rings => {
        const edges = [];
        for (const g of rings) {
          const pts = []; let u = 0, v = 0;
          for (let i = 0; i < g.length; i += 2) { u += g[i]; v += g[i + 1]; pts.push([x + u / 1e5, my(y + v / 1e5)]); }
          pts.forEach((a, i) => {
            const b = pts[(i + 1) % pts.length], e = [a[0], a[1], b[0], b[1]];
            edges.push(e);
            // Schnittkanten auf der Kachelgrenze liegen mitten im Land, sie sind keine Küste
            if (a[0] === b[0] && (a[0] === x || a[0] === x + 1) || a[1] === b[1] && (a[1] === my(y) || a[1] === my(y + 1))) return;
            for (let cx = Math.floor(Math.min(a[0], b[0]) / CELL); cx <= Math.floor(Math.max(a[0], b[0]) / CELL); cx++)
              for (let cy = Math.floor(Math.min(a[1], b[1]) / CELL); cy <= Math.floor(Math.max(a[1], b[1]) / CELL); cy++) {
                const k = cellKey(cx, cy), c = grid.get(k); c ? c.push(e) : grid.set(k, [e]);
              }
          });
        }
        return edges;
      });
      job.catch(() => tiles.delete(key));
      tiles.set(key, job);
    }
    return tiles.get(key);
  };
  const loadLand = async (box, get) => {                     // box: [W, S, O, N] in Grad
    const jobs = [];
    for (let x = Math.floor(box[0]); x < box[2]; x++) for (let y = Math.floor(box[1]); y < box[3]; y++) jobs.push(loadTile(x, y, get));
    await Promise.all(jobs);
  };
  /* ---------- Verkehrstrennung und Sperrzonen ----------
     zones: Inhalt von zonen.json, on: {tss, stop}, from und to: Zeitraum in ms. Ergebnis für plan() oder null.
     ways: Vierecke der Einbahnwege {p, dir: Kurs, box}, je Feld von LANE Grad; stop: Ringe der Sperrzonen, die im Zeitraum gelten */
  const LANE = .1, TOL = 10;                                // TOL: so viel Grad darf der Bug beim Queren neben der Senkrechten liegen
  const inside = (p, x, y) => { let odd = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < p[i][0] + (y - p[i][1]) / (p[j][1] - p[i][1]) * (p[j][0] - p[i][0])) odd = !odd; return odd; };
  const makeRules = (zones, on, from, to) => {
    const line = a => { const out = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; out.push([x / 1e5, my(y / 1e5)]); } return out; };
    const ways = new Map(), stop = [];
    if (on.tss) for (const w of zones.ways || []) {
      const [mid, l, r] = w.map(line);
      for (let i = 1; i < mid.length; i++) {
        const p = [l[i - 1], l[i], r[i], r[i - 1]], X = p.map(q => q[0]), Y = p.map(q => q[1]);
        const q = {p, dir: Math.atan2(mid[i][0] - mid[i - 1][0], mid[i][1] - mid[i - 1][1]) / RAD, box: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]};
        for (let cx = Math.floor(q.box[0] / LANE); cx <= q.box[2] / LANE; cx++) for (let cy = Math.floor(q.box[1] / LANE); cy <= q.box[3] / LANE; cy++) { const k = cellKey(cx, cy), c = ways.get(k); c ? c.push(q) : ways.set(k, [q]); }
      }
    }
    const days = new Set(); for (let t = from; t < to + 864e5; t += 864e5) { const d = new Date(Math.min(t, to)); days.add((d.getMonth() + 1) * 100 + d.getDate()); }
    if (on.stop) for (const z of zones.stop) {
      const [a, b] = z.s || [];                              // Monat * 100 + Tag, auch über Neujahr
      if (!a || [...days].some(d => a <= b ? d >= a && d <= b : d >= a || d <= b)) stop.push({name: z.n || z.k || '', rings: z.p.map(line)});
    }
    return ways.size || stop.length ? {ways: ways.size ? ways : null, stop} : null;
  };
  let bans = null;                                          // Kanten der Sperrzonen des laufenden Plans, je Zelle wie grid
  const coast = k => { const a = grid.get(k), b = bans && bans.get(k); return a && b ? a.concat(b) : a || b; };
  /* Einbahnwege an der Strecke: {near: Vierecke, f: Anteile der Strecke, an denen sie einen Rand schneidet} oder null */
  const lanesOn = (ways, x1, y1, x2, y2) => {
    const xa = Math.min(x1, x2), xb = Math.max(x1, x2), ya = Math.min(y1, y2), yb = Math.max(y1, y2), near = [];
    for (let cx = Math.floor(xa / LANE); cx <= xb / LANE; cx++) for (let cy = Math.floor(ya / LANE); cy <= yb / LANE; cy++) {
      const c = ways.get(cellKey(cx, cy));
      if (c) for (const q of c) if (xb > q.box[0] && xa < q.box[2] && yb > q.box[1] && ya < q.box[3] && !near.includes(q)) near.push(q);
    }
    if (!near.length) return null;
    const f = [1], dx = x2 - x1, dy = y2 - y1;
    for (const q of near) for (let i = 0; i < 4; i++) {
      const a = q.p[i], b = q.p[(i + 1) % 4], ex = b[0] - a[0], ey = b[1] - a[1], d = dx * ey - dy * ex;
      if (Math.abs(d) < 1e-15) continue;
      const t = ((a[0] - x1) * ey - (a[1] - y1) * ex) / d, u = ((a[0] - x1) * dy - (a[1] - y1) * dx) / d;
      if (t > 1e-6 && t < 1 && u >= 0 && u <= 1) f.push(t);
    }
    return {near, f: f.sort((a, b) => a - b)};
  };
  // Abweichung des Bugs von der Senkrechten in Grad; mehrere Wege übereinander: die größte. -1 = kein Einbahnweg
  const offSquare = (lanes, x, y, head) => { let m = -1; for (const q of lanes.near) if (inside(q.p, x, y)) m = Math.max(m, Math.abs(Math.abs(((head - q.dir + 540) % 360 + 360) % 360 - 180) - 90)); return m; };
  const ptSeg = (px, py, a, b, c, d) => {
    const ux = c - a, uy = d - b, l = ux * ux + uy * uy;
    const t = l ? Math.max(0, Math.min(1, ((px - a) * ux + (py - b) * uy) / l)) : 0;
    return Math.hypot(px - a - t * ux, py - b - t * uy);
  };
  const side = (x1, y1, x2, y2, x3, y3) => (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
  const segSeg = (a, b, c, d, e, f, g, h) => {
    if (side(a, b, c, d, e, f) * side(a, b, c, d, g, h) <= 0 && side(e, f, g, h, a, b) * side(e, f, g, h, c, d) <= 0) return 0;
    return Math.min(ptSeg(a, b, e, f, g, h), ptSeg(c, d, e, f, g, h), ptSeg(e, f, a, b, c, d), ptSeg(g, h, a, b, c, d));
  };
  const inLand = async p => {
    const x = p.lon, y = my(p.lat), edges = await tiles.get(Math.floor(p.lon) + '_' + Math.floor(p.lat));
    let odd = false;
    for (const [a, b, c, d] of edges) if ((b > y) !== (d > y) && x < a + (y - b) / (d - b) * (c - a)) odd = !odd;
    return odd;
  };
  /* Ist die Strecke frei? margin in sm. Rund um ends (Start, Ziel, Wegpunkte) genügt es, Land nicht zu berühren;
     Küste im Umkreis skip wird ignoriert, wenn der Punkt durch die vereinfachte Küstenlinie knapp an Land liegt. */
  const free = (x1, y1, x2, y2, margin, ends) => {
    const pad = margin / nmPer((y1 + y2) / 2), w = pad + CELL * .01;
    const lo = Math.floor((Math.min(y1, y2) - w) / CELL), hi = Math.floor((Math.max(y1, y2) + w) / CELL);
    const xa = Math.min(x1, x2), xb = Math.max(x1, x2);
    for (let cy = lo; cy <= hi; cy++) {
      let l = xa, r = xb;
      if (Math.abs(y2 - y1) > 1e-9) {                        // nur die Zellen, die die Linie in dieser Reihe braucht
        const f = y => x1 + (Math.max(0, Math.min(1, (y - y1) / (y2 - y1)))) * (x2 - x1);
        const p = f(cy * CELL - w), q = f((cy + 1) * CELL + w);
        l = Math.min(p, q); r = Math.max(p, q);
      }
      for (let cx = Math.floor((l - w) / CELL); cx <= Math.floor((r + w) / CELL); cx++) {
        const c = coast(cellKey(cx, cy));
        if (!c) continue;
        for (let i = 0; i < c.length; i++) {
          const e = c[i], d = segSeg(x1, y1, x2, y2, e[0], e[1], e[2], e[3]);
          if (d > 0 && d >= pad) continue;
          let ok = false;
          for (const m of ends) {
            const near = ptSeg(m.x, m.y, e[0], e[1], e[2], e[3]);
            if (near <= m.skip || d > 0 && near <= m.relax) { ok = true; break; }
          }
          if (!ok) return false;
        }
      }
    }
    return true;
  };

  /* ---------- Polar ----------
     Tabelle in 0,5-kn- und 1-Grad-Schritten */
  const TW = 121, TA = 181;
  const makeSpeed = (polar, percent = 100) => {               // percent: Leistung der Polar, 100 = unverändert
    const {tws, twa, v} = polar, tab = new Float32Array(TW * TA), n = twa.length - 1;
    const at = (row, w) => {                                // über dem höchsten Wind der Tabelle bleibt die Fahrt gleich
      if (w <= tws[0]) return tws[0] ? row[0] * w / tws[0] : row[0];
      for (let i = 1; i < tws.length; i++) if (w <= tws[i]) return row[i - 1] + (row[i] - row[i - 1]) * (w - tws[i - 1]) / (tws[i] - tws[i - 1]);
      return row[row.length - 1];
    };
    for (let i = 0; i < TW; i++) for (let a = 0; a < TA; a++) {
      const w = i / 2; let s;
      if (a <= twa[0]) s = twa[0] ? at(v[0], w) * a / twa[0] : at(v[0], w);
      else if (a >= twa[n]) s = at(v[n], w) * (twa[n] > 90 ? Math.cos(twa[n] * RAD) / Math.cos(a * RAD) : 1);  // tiefer: gleiches VMG
      else { let k = 1; while (a > twa[k]) k++; const p = at(v[k - 1], w), q = at(v[k], w); s = p + (q - p) * (a - twa[k - 1]) / (twa[k] - twa[k - 1]); }
      tab[i * TA + a] = s * percent / 100;
    }
    const f = (w, a) => {
      const p = Math.min(w * 2, TW - 1.001), i = p | 0, u = p - i, k = Math.min(a | 0, TA - 2), t = a - k, o = i * TA + k;
      return (tab[o] * (1 - t) + tab[o + 1] * t) * (1 - u) + (tab[o + TA] * (1 - t) + tab[o + TA + 1] * t) * u;
    };
    // Fahrt unter Segeln auf einem segelbaren Kurs: zu hoch oder zu tief zählt der beste Kreuzwinkel
    const up = [], down = [];
    for (let i = 0; i < TW; i++) {
      let u = 0, d = 0; up[i] = 45; down[i] = 180;
      for (let a = 0; a < TA; a++) { const x = tab[i * TA + a] * Math.cos(a * RAD); if (x > u + 1e-6) { u = x; up[i] = a; } if (-x > d + 1e-6) { d = -x; down[i] = a; } }
    }
    f.sailable = (w, a) => { const i = Math.min(Math.round(w * 2), TW - 1); return Math.min(Math.max(a, up[i]), down[i]); };
    f.upTo = w => { let m = 0; const n = Math.min(TW, Math.ceil(w * 2) + 2) * TA; for (let i = 0; i < n; i++) m = Math.max(m, tab[i]); return m; };  // höchste Fahrt bis zu diesem Wind
    return f;
  };

  /* ---------- Fahrzeit ----------
     wind: {lon0, lat0, step, nx, ny, t0, nt, u, v}, stündlich, kn. Ohne wind: konstante Fahrt (nur Wegsuche) */
  const TACK = 60;                                          // Sekunden je Wende oder Halse
  const SKEW = 120;                                         // Strafzeit in Sekunden je sm im Einbahnweg bei 10 Grad neben der Senkrechten, bei 5 Grad ein Viertel
  /* ---------- Wellen und Strömung ----------
     marine: {lon0, lat0, step, nx, ny, t0, nt, hw, tw, dw, hs, ts, ds, cu, cv, sea}: Windsee und Dünung mit Höhe (m), Periode (s),
     Richtung (woher), Strömung in kn nach Ost und Nord, sea = 1 auf See.
     Verlust = 3,44 * (Höhe / Wasserlinie)^1,5 * Periode * Winkel, höchstens 50 %. Der Beiwert 3,44 ergibt 20 % bei 10 m Wasserlinie,
     1,5 m Welle und 4,5 s direkt gegenan. Periode: voll bis 3,5 Bootslängen Wellenlänge, darüber abnehmend. Winkel: cos(0,8 * Winkel) */
  const prepareSea = (m, lwl, percent) => {
    if (!m) return null;
    const size = m.hw.length, sea = {...m, max: 0, waves: percent > 0};
    const part = (h, t, d) => {
      const amp = new Float32Array(size), x = new Float32Array(size), y = new Float32Array(size);
      for (let i = 0; i < size; i++) {
        const long = Math.min(1, 3.5 * lwl / Math.max(1.56 * t[i] * t[i], .01));
        amp[i] = percent / 100 * 3.44 * (h[i] / lwl) ** 1.5 * long;
        x[i] = h[i] * Math.sin(d[i] * RAD); y[i] = h[i] * Math.cos(d[i] * RAD);
      }
      return {amp, x, y};
    };
    sea.a = part(m.hw, m.tw, m.dw); sea.b = part(m.hs, m.ts, m.ds);
    for (let i = 0; i < size; i++) sea.max = Math.max(sea.max, Math.hypot(m.cu[i], m.cv[i]));
    return sea;
  };
  // Gewichte der acht Nachbarwerte in Ort und Zeit; außerhalb gilt der Rand
  const at8 = Array(8).fill(0), wt8 = Array(8).fill(0);
  const locate = (g, lat, lon, t) => {
    const px = Math.min(Math.max((lon - g.lon0) / g.step, 0), g.nx - 1), py = Math.min(Math.max((lat - g.lat0) / g.step, 0), g.ny - 1), pt = Math.min(Math.max((t - g.t0) / 3600, 0), g.nt - 1);
    const ix = Math.min(px | 0, g.nx - 2), iy = Math.min(py | 0, g.ny - 2), it = Math.min(pt | 0, g.nt - 2), fx = px - ix, fy = py - iy, ft = pt - it;
    for (let k = 0; k < 8; k++) {
      at8[k] = ((it + (k >> 2)) * g.ny + iy + (k >> 1 & 1)) * g.nx + ix + (k & 1);
      wt8[k] = (k >> 2 ? ft : 1 - ft) * (k >> 1 & 1 ? fy : 1 - fy) * (k & 1 ? fx : 1 - fx);
    }
  };
  const mix8 = g => g[at8[0]] * wt8[0] + g[at8[1]] * wt8[1] + g[at8[2]] * wt8[2] + g[at8[3]] * wt8[3] + g[at8[4]] * wt8[4] + g[at8[5]] * wt8[5] + g[at8[6]] * wt8[6] + g[at8[7]] * wt8[7];
  const turn = a => ((a + 540) % 360 + 360) % 360 - 180;    // Winkel auf -180 bis 180 Grad

  /* Astronomische Nacht: Sonne mehr als 18 Grad unter dem Horizont. Ergebnis > 0 in der Nacht (Sinus-Abstand zur Grenze) */
  const LIMIT = Math.sin(-18 * RAD), suns = new Map();
  const dark = (lat, lon, t) => {
    const hour = Math.floor(t / 3600); let q = suns.get(hour);
    if (!q) {
      const n = (hour * 3600 + 1800) / 86400 - 10957.5, g = (357.528 + .9856003 * n) * RAD;       // Tage seit 1.1.2000, 12 Uhr UTC
      const l = (280.46 + .9856474 * n + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, e = 23.436 * RAD, d = Math.asin(Math.sin(e) * Math.sin(l));
      q = {sin: Math.sin(d), cos: Math.cos(d), ra: Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD}; suns.set(hour, q);
    }
    const side = 280.46062 + 360.98564737 * (t / 86400 - 10957.5) + lon - q.ra;
    return LIMIT - Math.sin(lat * RAD) * q.sin - Math.cos(lat * RAD) * q.cos * Math.cos(side * RAD);
  };

  /* opt: {gust: mit Böen statt mittlerem Wind rechnen, motor: {limit kn, after s, kn} oder null, sea: aus prepareSea oder null, night: Prozent der Fahrt unter Segeln in der Nacht,
     more: so viel Prozent mehr Fahrzeit sind erlaubt, wenn dafür Manöver wegfallen}
     Der Motor läuft, sobald die mögliche Fahrt unter Segeln after Sekunden lang unter limit lag, und geht aus, wenn sie wieder darüber liegt.
     Maßgeblich ist der Kurs entlang des kürzesten Wegs (s.path), sonst lohnten sich Umwege, nur damit der Motor anspringt */
  const makeSailor = (wind, speed, opt = {}) => {
    const motor = opt.motor || null, sea = opt.sea || null, night = (opt.night ?? 100) / 100, end = wind ? wind.t0 + (wind.nt - 1) * 3600 : Infinity;
    // Höchstmögliche Fahrt bei diesem Wind: je genauer, desto weniger muss die Suche prüfen
    let vmax = 6;
    if (wind) {
      let top = 0; const g = opt.gust && wind.g;
      for (let i = 0; i < wind.u.length; i++) top = Math.max(top, g ? g[i] : Math.hypot(wind.u[i], wind.v[i]));
      vmax = Math.max(speed.upTo(top + (sea ? sea.max : 0)), motor ? motor.kn : 0, 1) + (sea ? sea.max : 0);
    }
    const s = {vmax, end, motor: !!motor || !wind, tack: 0, slow: 0, log: null, path: null, zone: null, ways: opt.ways || null, pen: 0, turns: 0, was: null, most: Infinity};   // turns: Manöver der letzten Strecke; was: letzter {a: Windwinkel, dir: Kurs} fürs Protokoll; most: so viele sind beim Glätten erlaubt; ways: Einbahnwege, pen: Strafzeit für schräges Queren, nur zum Vergleichen beim Glätten
    const slim = (x, y) => s.zone.has(cellKey(Math.floor(x * 100), Math.floor(y * 100)));
    // Zeit nach der Strecke; setzt s.tack (+1 / -1 = Wind von Steuerbord / Backbord, 0 = Motor) und s.slow (Sekunden unter der Grenze)
    s.go = (x1, y1, x2, y2, t, tack, slow) => {
      const dx = x2 - x1, dy = y2 - y1, nm = Math.hypot(dx, dy) * nmPer((y1 + y2) / 2);
      s.turns = 0;
      const course = Math.atan2(dx, dy) / RAD, lanes = s.ways && lanesOn(s.ways, x1, y1, x2, y2);
      if (!wind) {
        if (lanes) for (let i = 0, p = 0; i < lanes.f.length; p = lanes.f[i++]) { const f = (p + lanes.f[i]) / 2; if (offSquare(lanes, x1 + dx * f, y1 + dy * f, course) > TOL) return Infinity; }
        s.tack = 0; return t + nm / vmax * 3600;
      }
      const sin = Math.sin(course * RAD), cos = Math.cos(course * RAD);
      let done = 0, way = course;
      if (motor && s.path) {
        const mx = x1 + dx / 2, my2 = y1 + dy / 2; let d = Infinity;
        for (let i = 1; i < s.path.length; i++) {
          const p = s.path[i - 1], q = s.path[i], e = ptSeg(mx, my2, p.x, p.y, q.x, q.y);
          if (e < d) { d = e; way = Math.atan2(q.x - p.x, q.y - p.y) / RAD; }
        }
      }
      while (nm - done > 1e-6) {
        if (t > end) return Infinity;
        const part = Math.min(2, (lanes ? lanes.f.find(q => q * nm > done + 1e-6) * nm || nm : nm) - done), f = (done + part / 2) / nm, lat = latOf(y1 + dy * f), lon = x1 + dx * f;
        const lane = lanes && offSquare(lanes, lon, y1 + dy * f, course) >= 0;
        locate(wind, lat, lon, t);
        let u = mix8(wind.u), v = mix8(wind.v); const mean = Math.hypot(u, v), gust = wind.g ? Math.max(mean, mix8(wind.g)) : mean;
        if (opt.gust && mean > 0) { u *= gust / mean; v *= gust / mean; }
        let cx = 0, cy = 0, ampA = 0, ampB = 0, dirA = 0, dirB = 0, high = 0;
        if (sea) {
          locate(sea, lat, lon, t); cx = mix8(sea.cu); cy = mix8(sea.cv);
          if (sea.waves || s.log) {
            const ax = mix8(sea.a.x), ay = mix8(sea.a.y), bx = mix8(sea.b.x), by = mix8(sea.b.y);
            ampA = mix8(sea.a.amp); ampB = mix8(sea.b.amp); dirA = Math.atan2(ax, ay) / RAD; dirB = Math.atan2(bx, by) / RAD;
            if (s.log) high = Math.hypot(mix8(sea.hw), mix8(sea.hs));
          }
          u -= cx; v -= cy;                                 // fürs Segeln zählt der Wind relativ zum Wasser
        }
        let left = 1800, dim = 1;                           // höchstens 30 Minuten mit denselben Werten, nicht über den Wechsel von Tag und Nacht hinweg
        if (night < 1) {
          const now = dark(lat, lon, t);
          if (now > 0) dim = night;
          if (Math.abs(now) < .14) { const then = dark(lat, lon, t + left); if (now > 0 !== then > 0) left = Math.max(1, left * now / (now - then) + 1); }
        }
        const w = Math.hypot(u, v), from = Math.atan2(-u, -v) / RAD;
        const loss = (amp, dir, head) => amp > 0 ? Math.min(.5, amp * Math.max(0, Math.cos(Math.abs(turn(dir - head)) * .8 * RAD))) : 0;
        const calm = head => Math.max(.5, (1 - loss(ampA, dirA, head)) * (1 - loss(ampB, dirB, head)));   // Faktor durch Wellen
        let engine = false, weak = false;
        if (motor) {
          const a = turn(from - way), b = speed.sailable(w, Math.abs(a));
          weak = speed(w, b) * dim * calm(from - (a < 0 ? -b : b)) < motor.limit;
          if (!weak) slow = 0;
          engine = weak && slow >= motor.after - 1;
          if (lane) engine = speed(w, Math.abs(turn(from - course))) * dim * calm(course) < motor.limit;   // im Einbahnweg gleich Motor statt trödeln oder kreuzen
        }
        // Vorhaltewinkel gegen die Strömung: der Weg über Grund soll auf dem Kurs bleiben
        let lead = 0, kn = 0, wave = 1, a = 0, still = 0; const along = cx * sin + cy * cos, cross = cx * cos - cy * sin;
        for (let k = 0; k < (cross ? 3 : 1); k++) {
          const head = course + lead; a = turn(from - head); wave = sea ? calm(head) : 1;
          still = engine ? motor.kn : speed(w, Math.abs(a)) * dim;
          if (!engine && s.zone) {                          // in Engstellen zählen kurze Kreuzschläge pauschal mit 15 % Abzug
            const b = speed.sailable(w, Math.abs(a));
            if (Math.abs(b - Math.abs(a)) > .5 && slim(lon, y1 + dy * f)) still = Math.max(still, speed(w, b) * dim * .85 * Math.cos(b * RAD) / Math.cos(a * RAD));
          } kn = still * wave;
          if (cross) { if (Math.abs(cross) >= kn) { kn = 0; break; } lead = Math.asin(-cross / kn) / RAD; }
        }
        let off = 0;
        if (lane) { off = offSquare(lanes, lon, y1 + dy * f, course + lead); if (off > TOL) return Infinity; }
        const drift = Math.cos(lead * RAD), over = kn ? kn * drift + along : 0;                              // Fahrt über Grund
        if (engine) tack = 0; else {
          const now = a >= 0 ? 1 : -1;
          if (tack && now !== tack && Math.abs(a) < 175) {
            // Wende, wenn der Bug den kürzeren Weg durch den Wind hat, sonst Halse. dir: Kurs vor dem Manöver
            if (s.log) s.log.marks.push({x: x1 + dx * done / nm, y: y1 + dy * done / nm, tack: Math.abs(s.was ? s.was.a : a) + Math.abs(a) < 180, dir: s.was ? s.was.dir : course});
            t += TACK; s.turns++;
          }
          if (!tack || Math.abs(a) < 175) tack = now;         // genau vor dem Wind zählt der Seitenwechsel erst beim Anluven
          if (weak && !lane) left = Math.min(left, motor.after - slow);
        }
        if (over < .05) left = Math.min(left, 900);         // kein Vorankommen: warten
        const go = over < .05 ? 0 : Math.min(part, over * left / 3600), dt = go ? go / over * 3600 : left;
        if (lane) s.pen += go * (off / TOL) ** 2 * SKEW;
        if (s.log) {
          const l = s.log; if (lane && go) l.lanes.push({t, dir: course + lead, nm: go, off}); l.wind = Math.max(l.wind, mean); l.gust = Math.max(l.gust, gust); l.wave = Math.max(l.wave, high);
          if (engine) l.motor += dt;
          if (go && wave < 1) l.lost += dt * (1 - over / (still * drift + along));
        }
        t += dt; done += go;
        if (s.log) s.log.track.push({x: x1 + dx * done / nm, y: y1 + dy * done / nm, t, motor: engine, kn: opt.gust ? gust : mean});
        if (s.log) s.was = {a, dir: course};
        if (weak && !engine) slow += dt;
      }
      s.tack = tack; s.slow = slow;
      return t > end ? Infinity : t;
    };
    return s;
  };

  /* Reffstufe 0, 1 oder 2 je Stück der Strecke (Stück i endet bei track[i]). one, two: gerefft wird ab so viel wahrem Wind in kn.
     Ausgerefft wird erst 2 kn darunter. Pausen unter 30 Minuten zwischen zwei Reffs bleiben gerefft. Unter Motor 0 */
  const reefs = (track, one, two) => {
    let now = 0;
    const out = track.map((q, i) => {
      if (!i || q.motor) return now = 0;
      now = q.kn >= two ? 2 : q.kn >= one ? (now === 2 && q.kn >= two - 2 ? 2 : 1) : now === 2 && q.kn >= two - 2 ? 2 : now && q.kn >= one - 2 ? 1 : 0;
      return now;
    });
    for (const level of [2, 1]) for (let i = 1; i < out.length;) {
      if (out[i] >= level || track[i].motor) { i++; continue; }
      let k = i; while (k < out.length && out[k] < level && !track[k].motor) k++;
      if (i > 1 && out[i - 1] >= level && k < out.length && out[k] >= level && track[k - 1].t - track[i - 1].t < 1800) for (let j = i; j < k; j++) out[j] = level;
      i = k;
    }
    return out;
  };

  /* Wind an einem Ort: {kn, dir} oder null außerhalb von Ausschnitt und Vorhersage */
  const within = (g, lat, lon, t) => lon >= g.lon0 && lat >= g.lat0 && t >= g.t0 && lon <= g.lon0 + (g.nx - 1) * g.step && lat <= g.lat0 + (g.ny - 1) * g.step && t <= g.t0 + (g.nt - 1) * 3600;
  const windAt = (w, lat, lon, t, gust) => {
    if (!within(w, lat, lon, t) || gust && !w.g) return null;
    locate(w, lat, lon, t);
    const u = mix8(w.u), v = mix8(w.v), mean = Math.hypot(u, v);
    return {kn: gust ? Math.max(mean, mix8(w.g)) : mean, dir: (Math.atan2(-u, -v) / RAD + 360) % 360};
  };
  /* Wellen: {h, period, dir (woher)} der höheren von Windsee und Dünung, h als Gesamthöhe. Strömung: {kn, dir (wohin)}. null über Land */
  const waveAt = (m, lat, lon, t, heightOnly) => {
    if (!within(m, lat, lon, t)) return null;
    locate(m, lat, lon, t);
    if (mix8(m.sea) < .5) return null;
    const a = mix8(m.hw), b = mix8(m.hs), h = Math.hypot(a, b);
    if (heightOnly) return h;
    const k = wt8.indexOf(Math.max(...wt8)), i = at8[k];
    return {h, period: a >= b ? m.tw[i] : m.ts[i], dir: a >= b ? m.dw[i] : m.ds[i]};
  };
  const currentAt = (m, lat, lon, t) => {
    if (!within(m, lat, lon, t)) return null;
    locate(m, lat, lon, t);
    if (mix8(m.sea) < .5) return null;
    const x = mix8(m.cu), y = mix8(m.cv);
    return {kn: Math.hypot(x, y), dir: (Math.atan2(x, y) / RAD + 360) % 360};
  };

  /* ---------- Suche (A* auf einem Gitter, das um Start und Ziel feiner wird) ---------- */
  const DIRS = [];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    let a = Math.abs(i), b = Math.abs(j); while (b) [a, b] = [b, a % b];
    if (a === 1) DIRS.push([i, j]);
  }
  const heap = () => {
    const f = [], d = [];
    return {
      get size() { return f.length; },
      push(k, x) { let i = f.length; f.push(k); d.push(x); while (i) { const p = (i - 1) >> 1; if (f[p] <= k) break; f[i] = f[p]; d[i] = d[p]; i = p; } f[i] = k; d[i] = x; },
      pop() {
        const top = d[0], k = f.pop(), x = d.pop(), n = f.length;
        if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && f[c + 1] < f[c]) c++; if (f[c] >= k) break; f[i] = f[c]; d[i] = d[c]; i = c; } f[i] = k; d[i] = x; }
        return top;
      }
    };
  };
  /* leg: {a, b, margin, ends, box, cache, path, rail}; Ergebnis: Punkte oder null.
     few: {limit, min, max}: nicht die schnellste Route, sondern die mit den wenigsten Manövern (min bis max), die bis limit ankommt.
     Dazu kommen die Wege nach Manövern geordnet dran, und je Punkt zählt nur, wer mit mehr Manövern auch früher da ist.
     rail: Leitlinie durch Engstellen, für die das Gitter zu grob ist: [{x, y, next: Verbindung zum nächsten Punkt}] */
  const search = async (leg, sailor, t0, alive, init = {tack: 0, slow: 0}, few = null) => {
    const {a, b, margin, ends, box, cache} = leg;
    const scale = nmPer((a.y + b.y) / 2), len = Math.hypot(b.x - a.x, b.y - a.y);
    const H = Math.min(4, Math.max(.15, len * scale / 60)) / scale;
    const K = Math.max(0, Math.min(7, Math.ceil(Math.log2(H * scale / .06)))), U = H / 2 ** K, full = 2 ** K;
    const N = 2 ** 20, id = (i, j) => (i + N) * 2 * N + j + N;
    const cosMin = Math.min(nmPer(box[1]), nmPer(box[3])), h = (x, y) => Math.hypot(b.x - x, b.y - y) * cosMin / sailor.vmax * 3600;
    const RAIL = 2 ** 19, rail = leg.rail || [], link = 3 * H;
    const best = new Map(), open = heap(), GOAL = -1, motorless = !sailor.motor;
    const start = {i: 0, j: 0, x: a.x, y: a.y, t: t0, tack: init.tack, slow: init.slow, turns: 0, from: null, key: id(0, 0) * 3 + init.tack + 1};
    const wait = new Map();                                 // nur mit few: beste Zeit je Punkt und Manöverzahl, noch nicht abgearbeitet
    if (!few) best.set(start.key, t0);
    open.push(t0 + h(a.x, a.y), start);
    let tick = performance.now();
    while (open.size) {
      if (performance.now() - tick > 40) { await pause(); if (!alive()) return null; tick = performance.now(); }
      const n = open.pop();
      if (few) { if (best.get(n.key) <= n.t) continue; best.set(n.key, n.t); }
      else if (n.t > best.get(n.key)) continue;
      if (n.key === GOAL) { const out = []; for (let p = n; p; p = p.from) out.push({x: p.x, y: p.y}); out.reverse(); out.t = n.t; out.turns = n.turns; return out; }
      const da = Math.hypot(n.x - a.x, n.y - a.y), db = Math.hypot(n.x - b.x, n.y - b.y), nid = id(n.i, n.j);
      const reach = (key, i, j, x, y, ck) => {
        let ok = cache.get(ck);
        if (ok === undefined) { ok = free(n.x, n.y, x, y, margin, ends); cache.set(ck, ok); }
        if (!ok) return;
        if (key !== GOAL) {                                  // schon auf jede Art früher erreicht, als es von hier aus möglich wäre
          const soon = n.t + Math.hypot(x - n.x, y - n.y) * cosMin / sailor.vmax * 3600, p = best.get(key * 3), q = best.get(key * 3 + 1), w = best.get(key * 3 + 2);
          if (q <= soon && w <= soon && p <= soon || motorless && w <= soon && p <= soon) return;
        }
        const t = sailor.go(n.x, n.y, x, y, n.t, n.tack, n.slow);
        if (t === Infinity) return;
        const k = key === GOAL ? GOAL : key * 3 + sailor.tack + 1, old = best.get(k), turns = n.turns + sailor.turns;
        if (old !== undefined && old <= t) return;
        let f = t + (key === GOAL ? 0 : h(x, y));
        if (few) {
          const w = k * 64 + turns;
          if (f > few.limit || turns > few.max || key === GOAL && turns < few.min || wait.get(w) <= t) return;
          wait.set(w, t); f += turns * 1e7 - t0;
        } else best.set(k, t);
        open.push(f, {i, j, x, y, t, turns, tack: sailor.tack, slow: sailor.slow, from: n, key: k});
      };
      if (db < 5 * H) reach(GOAL, 0, 0, b.x, b.y, nid * 400 + 399);
      for (let k = 0; k < rail.length; k++) {                // auf die Leitlinie, sie entlang oder von ihr herunter
        const p = rail[k], on = n.i === RAIL, side = on && (k === n.j + 1 && rail[n.j].next || k === n.j - 1 && p.next);
        if (side || !on && Math.abs(p.x - n.x) < link && Math.abs(p.y - n.y) < link) reach(id(RAIL, k), RAIL, k, p.x, p.y, 'r' + nid + '_' + k);
      }
      if (n.i === RAIL) {
        const ci = Math.round((n.x - a.x) / H), cj = Math.round((n.y - a.y) / H);
        for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) {
          const x = a.x + (ci + u) * H, y = a.y + (cj + v) * H;
          if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) reach(id((ci + u) * full, (cj + v) * full), (ci + u) * full, (cj + v) * full, x, y, 'l' + nid + '_' + u + '_' + v);
        }
        if (Math.min(da, db) < 10 * H) for (let k = 1; k <= K; k++) {   // nahe an Start und Ziel auch auf die feinen Stufen
          const s = full >> k, fi = Math.round((n.x - a.x) / U / s) * s, fj = Math.round((n.y - a.y) / U / s) * s;
          if (Math.min(da, db) < 10 * U * s) reach(id(fi, fj), fi, fj, a.x + fi * U, a.y + fj * U, 'f' + nid + '_' + k);
        }
        continue;
      }
      for (let k = 0; k <= K; k++) {
        const s = full >> k;
        if (n.i % s || n.j % s) continue;
        if (k && Math.min(da, db) > 10 * U * s) break;       // feinere Stufen nur nahe an Start und Ziel
        for (let q = 0; q < DIRS.length; q++) {
          const i = n.i + DIRS[q][0] * s, j = n.j + DIRS[q][1] * s, x = a.x + i * U, y = a.y + j * U;
          if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
          reach(id(i, j), i, j, x, y, nid * 400 + k * 48 + q);
        }
      }
    }
    return null;
  };
  /* Kurve: Knicke zwischen den Manövern in kleine Stücke teilen und runden. Gerechnet wird immer auf der gebogenen Strecke.
     Wenden, Halsen und Wegpunkte bleiben, wo sie sind. Gerundet wird nur, wo es keine Zeit kostet und das Land weit genug weg ist */
  const bend = async (pts, run, sailor, t0, init, ok, scale, alive) => {
    const fresh = () => { sailor.log = {wind: 0, gust: 0, motor: 0, wave: 0, lost: 0, track: [], marks: [], lanes: []}; sailor.was = init.was; };
    fresh(); const plain = run(pts), top = plain + (plain - t0) * .002, marks = sailor.log.marks; sailor.log = null;
    if (plain === Infinity) return pts;
    const fits = list => { fresh(); const t = run(list), n = sailor.log.marks.length; sailor.log = null; return t <= top && n <= marks.length; };
    const long = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - pts[i].x, q.y - pts[i].y), 0) * scale;
    let c = null, good = null;
    // passt die Teilung nicht (an anderen Stellen gemessener Wind kann ein Manöver mehr ergeben), eine andere versuchen
    for (const part of [1, .7, 1.4, .5, 2]) {
      const step = Math.max(.5, Math.min(1.5, long / 40)) * part;
      c = [{...pts[0], fix: true, at: 0}];                     // at: nächster ursprünglicher Knick
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], m = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) * scale / step));
        for (let k = 1; k <= m; k++) c.push({x: p.x + (q.x - p.x) * k / m, y: p.y + (q.y - p.y) * k / m, at: k * 2 < m ? i - 1 : i, fix: k === m && (i === pts.length - 1 || marks.some(z => Math.hypot(z.x - q.x, z.y - q.y) < 1e-6))});
      }
      if (fits(c)) { good = c.slice(); break; }
    }
    if (!good) return pts;
    for (let r = 0; r < 24; r++) {
      let t = t0, tack = init.tack, slow = init.slow, moved = false;
      // zwei Stücke segeln: über den Punkt q nach e. {t, tack, slow} am Ende, turns auf dem Weg
      const via = (p, q, e) => { const t1 = sailor.go(p.x, p.y, q.x, q.y, t, tack, slow), n = sailor.turns; if (t1 === Infinity) return null; const t2 = sailor.go(q.x, q.y, e.x, e.y, t1, sailor.tack, sailor.slow); return {t: t2, tack: sailor.tack, turns: n + sailor.turns}; };
      for (let i = 1; i < c.length; i++) {
        const p = c[i - 1], q = c[i], e = c[i + 1];
        if (!q.fix) {
          const n = {x: q.x + ((p.x + e.x) / 2 - q.x) * .7, y: q.y + ((p.y + e.y) / 2 - q.y) * .7};
          if (Math.hypot(n.x - q.x, n.y - q.y) * scale > .002) {
            const old = via(p, q, e), now = via(p, n, e);
            if (old && now && now.t <= old.t + .5 && now.turns <= old.turns && now.tack === old.tack && ok(p, n) && ok(n, e)) { c[i] = {...q, ...n}; moved = true; }
          }
        }
        t = sailor.go(p.x, p.y, c[i].x, c[i].y, t, tack, slow); if (t === Infinity) break;
        tack = sailor.tack; slow = sailor.slow;
      }
      if (!moved) break;
      if (fits(c)) good = c.slice();
      else {                                                // Knick für Knick: wo es nicht passt, bleibt er, wie er war
        const next = c; c = good.slice();
        for (let k = 0; k < pts.length; k++) {
          const list = c.map((q, i) => next[i].at === k ? next[i] : q), i0 = list.findIndex(q => q.at === k), i1 = list.findLastIndex(q => q.at === k);
          if (i0 < 0) continue;
          if ((!i0 || ok(list[i0 - 1], list[i0])) && (i1 === list.length - 1 || ok(list[i1], list[i1 + 1])) && fits(list)) c = list;
          else c = c.map(q => q.at === k ? {...q, fix: true} : q);
        }
        good = c.slice();
      }
      await pause(); if (!alive()) return null;
    }
    return good;
  };

  /* Glätten: überflüssige Knicke entfernen und die übrigen verschieben, solange es schneller wird */
  const polish = async (leg, sailor, t0, pts, alive, init) => {
    const {margin, ends} = leg, ok = (p, q) => free(p.x, p.y, q.x, q.y, margin, ends);
    let turns = 0;
    const run = list => { let t = t0, k = init.tack, w = init.slow; turns = 0; sailor.pen = 0; for (let i = 1; i < list.length; i++) { t = sailor.go(list[i - 1].x, list[i - 1].y, list[i].x, list[i].y, t, k, w); if (t === Infinity) return t; k = sailor.tack; w = sailor.slow; turns += sailor.turns; } return turns > sailor.most ? Infinity : t + sailor.pen; };
    let best = run(pts), step = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y) / 40;
    const drop = () => { for (let again = true; again;) { again = false; for (let i = 1; i < pts.length - 1; i++) {
      const c = pts.filter((_, k) => k !== i), t = run(c);
      if (t <= best + 5 && ok(pts[i - 1], pts[i + 1])) { pts = c; best = t; again = true; i--; }
    } } };
    drop();
    for (let r = 0; r < 7; r++, step /= 1.8) {
      for (let i = 1; i < pts.length - 1; i++) for (let q = 0; q < 8; q++) {
        const p = {x: pts[i].x + step * Math.cos(q * Math.PI / 4), y: pts[i].y + step * Math.sin(q * Math.PI / 4)};
        const c = pts.slice(); c[i] = p;
        const t = run(c);
        if (t < best - 1 && ok(c[i - 1], p) && ok(p, c[i + 1])) { pts = c; best = t; }
      }
      drop(); await pause(); if (!alive()) return null;
    }
    if (leg.path) { pts = await bend(pts, run, sailor, t0, init, ok, nmPer((leg.a.y + leg.b.y) / 2), alive); if (!pts) return null; }
    sailor.log = {wind: 0, gust: 0, motor: 0, wave: 0, lost: 0, track: [], marks: [], lanes: []}; sailor.was = init.was;
    const t = run(pts) - sailor.pen, end = {tack: sailor.tack, slow: sailor.slow, was: sailor.was}, log = sailor.log; sailor.log = null;
    return {pts, t, end, log, turns};
  };

  /* ---------- Engstellen ----------
     Kürzester Weg auf einem feinen Raster mit Abstand zur Küste. pad: Rand um den Abschnitt in sm */
  const thread = async (leg, pad, alive) => {
    const {a, b, margin, ends} = leg, scale = nmPer((a.y + b.y) / 2), p = pad / scale;
    const x0 = Math.max(leg.box[0], Math.min(a.x, b.x) - p), x1 = Math.min(leg.box[2], Math.max(a.x, b.x) + p), y0 = Math.max(leg.box[1], Math.min(a.y, b.y) - p), y1 = Math.min(leg.box[3], Math.max(a.y, b.y) + p);
    const c = Math.max(.06 / scale, Math.sqrt((x1 - x0) * (y1 - y0) / 4e6)), nx = Math.ceil((x1 - x0) / c), ny = Math.ceil((y1 - y0) / c), n = nx * ny;
    const d = new Float32Array(n).fill(1e9);                // Abstand zur Küste in Rasterschritten
    for (let gx = Math.floor(x0 / CELL); gx <= x1 / CELL; gx++) for (let gy = Math.floor(y0 / CELL); gy <= y1 / CELL; gy++) for (const e of coast(cellKey(gx, gy)) || []) {
      const m = Math.ceil(Math.hypot(e[2] - e[0], e[3] - e[1]) / c * 3) + 1;
      for (let i = 0; i <= m; i++) {
        const u = (e[0] + (e[2] - e[0]) * i / m - x0) / c | 0, v = (e[1] + (e[3] - e[1]) * i / m - y0) / c | 0;
        if (u >= 0 && v >= 0 && u < nx && v < ny) d[v * nx + u] = 0;
      }
    }
    const pass = (i, j, w) => { if (d[j] + w < d[i]) d[i] = d[j] + w; }, R2 = Math.SQRT2;
    for (let v = 0; v < ny; v++) for (let u = 0; u < nx; u++) { const i = v * nx + u; if (u) pass(i, i - 1, 1); if (v) { pass(i, i - nx, 1); if (u) pass(i, i - nx - 1, R2); if (u < nx - 1) pass(i, i - nx + 1, R2); } }
    for (let v = ny - 1; v >= 0; v--) for (let u = nx - 1; u >= 0; u--) { const i = v * nx + u; if (u < nx - 1) pass(i, i + 1, 1); if (v < ny - 1) { pass(i, i + nx, 1); if (u < nx - 1) pass(i, i + nx + 1, R2); if (u) pass(i, i + nx - 1, R2); } }
    await pause(); if (!alive()) return null;
    const cell = q => Math.min(ny - 1, (q.y - y0) / c | 0) * nx + Math.min(nx - 1, (q.x - x0) / c | 0), X = i => x0 + (i % nx + .5) * c, Y = i => y0 + ((i / nx | 0) + .5) * c;
    const need = margin / scale / c + .7, wide = .3 / scale / c;
    const may = i => d[i] >= need || ends.some(q => { const w = Math.hypot(X(i) - q.x, Y(i) - q.y); return w <= q.skip + c || w <= q.relax && d[i] > 0; });
    const from = new Int32Array(n).fill(-1), g = new Float32Array(n).fill(1e9), shut = new Uint8Array(n), open = heap(), A = cell(a), B = cell(b), bx = B % nx, by = B / nx | 0;
    g[A] = 0; from[A] = A; open.push(0, A);
    let tick = performance.now(), count = 0;
    while (open.size) {
      if (!(++count & 4095) && performance.now() - tick > 40) { await pause(); if (!alive()) return null; tick = performance.now(); }
      const i = open.pop(), u = i % nx, v = i / nx | 0;
      if (i === B) break;
      if (shut[i]) continue;
      shut[i] = 1;
      const gi = g[i], near = d[i] < wide ? 1.5 : 1;
      for (let q = 0; q < 8; q++) {
        const du = q < 3 ? -1 : q < 5 ? 0 : 1, dv = [-1, 0, 1, -1, 1, -1, 0, 1][q], u2 = u + du, v2 = v + dv;
        if (u2 < 0 || v2 < 0 || u2 >= nx || v2 >= ny) continue;
        const j = v2 * nx + u2, t = Math.fround(gi + (du && dv ? R2 : 1) * near);
        if (t >= g[j] || !may(j) || du && dv && !(may(i + du) && may(i + dv * nx))) continue;
        g[j] = t; from[j] = i;
        const ax = Math.abs(u2 - bx), ay = Math.abs(v2 - by); open.push(t + Math.max(ax, ay) + (R2 - 1) * Math.min(ax, ay), j);
      }
    }
    if (from[B] < 0) return null;
    const way = [b]; for (let i = B; i !== A; i = from[i]) if (i !== B) way.push({x: X(i), y: Y(i)});
    way.push(a); way.reverse();
    const ok = (p, q) => free(p.x, p.y, q.x, q.y, margin, ends), out = [a];
    for (let i = 0; i < way.length - 1;) {                  // Zwischenpunkte auslassen, solange der Weg frei bleibt
      let k = i + 1; if (!ok(way[i], way[k])) return null;
      while (k < way.length - 1 && ok(way[i], way[k + 1])) k++;
      out.push(way[k]); i = k;
    }
    return out;
  };
  /* Enge Teile eines Wegs als Leitlinie, je Seite etwas verlängert */
  const railOf = leg => {
    const pts = [], scale = nmPer((leg.a.y + leg.b.y) / 2);
    leg.path.forEach((q, i) => {
      if (!i) return pts.push({...q});
      const p = leg.path[i - 1], m = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * scale / .7);
      for (let k = 1; k <= m; k++) pts.push({x: p.x + (q.x - p.x) * k / m, y: p.y + (q.y - p.y) * k / m});
    });
    const slim = pts.map((q, i) => i < pts.length - 1 && !free(q.x, q.y, pts[i + 1].x, pts[i + 1].y, 1, []));
    return pts.map((q, i) => ({...q, next: i < pts.length - 1 && slim.slice(Math.max(0, i - 4), i + 5).some(Boolean)})).filter((q, i, all) => q.next || i && all[i - 1].next);
  };

  /* Felder von 0,01 Grad, die höchstens 0,6 sm neben der Leitlinie liegen */
  const zoneOf = rail => {
    const zone = new Set();
    rail.forEach((p, i) => {
      if (!p.next) return;
      const q = rail[i + 1], w = .6 / nmPer(p.y);
      for (let cx = Math.floor((Math.min(p.x, q.x) - w) * 100); cx <= (Math.max(p.x, q.x) + w) * 100; cx++) for (let cy = Math.floor((Math.min(p.y, q.y) - w) * 100); cy <= (Math.max(p.y, q.y) + w) * 100; cy++)
        if (ptSeg((cx + .5) / 100, (cy + .5) / 100, p.x, p.y, q.x, q.y) < w) zone.add(cellKey(cx, cy));
    });
    return zone;
  };

  /* ---------- Planung ----------
     plan: Weg übers Wasser ohne Wind. Legt Ausschnitt und Landabstand je Abschnitt fest */
  // Landabstand in sm; zweiter Wert: Engstellen fein absuchen, mit Rand als Anteil der Länge
  const TRIES = [[.3], [.1], [.1, .5], [.05, .5], [.05, .15], [0, .5], [0, .15]];
  const nm = (p, q) => { const y1 = my(p.lat), y2 = my(q.lat); return Math.hypot(q.lon - p.lon, y2 - y1) * nmPer((y1 + y2) / 2); };
  // rules: aus makeRules oder null. Sperrzonen, in denen ein Wegpunkt liegt, bleiben außen vor und stehen in within
  const banned = (stop, pts) => {
    if (!stop.length) return {bans: null, within: []};
    const map = new Map(), within = [];
    for (const z of stop) {
      const at = pts.findIndex(p => z.rings.reduce((odd, r) => odd !== inside(r, p.lon, my(p.lat)), false));
      if (at >= 0) { within.push({at, name: z.name}); continue; }
      for (const r of z.rings) for (let i = 1; i < r.length; i++) {
        const e = [...r[i - 1], ...r[i]];
        for (let cx = Math.floor(Math.min(e[0], e[2]) / CELL); cx <= Math.floor(Math.max(e[0], e[2]) / CELL); cx++) for (let cy = Math.floor(Math.min(e[1], e[3]) / CELL); cy <= Math.floor(Math.max(e[1], e[3]) / CELL); cy++) { const k = cellKey(cx, cy), c = map.get(k); c ? c.push(e) : map.set(k, [e]); }
      }
    }
    return {bans: map, within};
  };
  const plan = async (pts, get, alive, rules = null) => {
    const area = areaOf(pts);
    if (!area) throw new Error('Für dieses Gebiet gibt es noch keine Küstendaten.');
    const lons = pts.map(p => p.lon), lats = pts.map(p => p.lat);
    const clip = (extra, W, S, O, N) => {
      const k = extra / 60, c = Math.cos((S + N) / 2 * RAD);
      return [Math.max(area[0], W - k / c), Math.max(area[1], S - k), Math.min(area[2], O + k / c), Math.min(area[3], N + k)];
    };
    const span = Math.max(...pts.slice(1).map((p, i) => nm(pts[i], p)));
    const big = clip(60 + span, Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats));
    await loadLand(big, get);
    const ends = [];
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i].lon, y = my(pts[i].lat), s = nmPer(y); let skip = -1;
      if (await inLand(pts[i])) {
        let d = Infinity; const r = Math.ceil(.6 / s / CELL), cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
        for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) for (const e of grid.get(cellKey(cx + u, cy + v)) || []) d = Math.min(d, ptSeg(x, y, ...e));
        if (d * s > .5) throw new Error('Punkt ' + (i + 1) + ' liegt an Land.');
        skip = d + .05 / s;
      }
      ends.push({x, y, skip, relax: 1.5 / s});
    }
    const shut = banned(rules ? rules.stop : [], pts), ways = rules && rules.ways; bans = shut.bans;
    const ship = makeSailor(null), strict = ways && makeSailor(null, null, {ways}), legs = []; let W = Infinity, S = Infinity, O = -Infinity, N = -Infinity;
    for (let i = 1; i < pts.length; i++) {
      let leg = null;
      for (const [margin, fine] of TRIES) {
        const l = {a: ends[i - 1], b: ends[i], margin, ends: [ends[i - 1], ends[i]], box: [big[0], my(big[1]), big[2], my(big[3])], cache: new Map()};
        const raw = fine ? await thread(l, 15 + span * fine, alive) : await search(l, ship, 0, alive), done = raw && await polish(l, ship, 0, raw, alive, {tack: 0, slow: 0});
        if (!alive()) return null;
        let path = done && done.pts;
        if (path && strict && path.some((q, k) => k && strict.go(path[k - 1].x, path[k - 1].y, q.x, q.y, 0, 0, 0) === Infinity)) {
          // der kürzeste Weg läuft falsch durch einen Einbahnweg: noch einmal suchen, Einbahnwege nur quer
          l.path = path; if (fine) l.rail = railOf(l);
          const way = await search(l, strict, 0, alive), good = way && await polish({...l, path: null}, strict, 0, way, alive, {tack: 0, slow: 0});
          if (!alive()) return null;
          if (!good) throw new Error('Zwischen Punkt ' + i + ' und ' + (i + 1) + ' gibt es keinen erlaubten Weg: Verkehrstrennungsgebiete dürfen nur im rechten Winkel gequert werden. Setze einen Wegpunkt anders oder schalte „Verkehrstrennung“ aus.');
          path = good.pts;
        }
        if (path) { leg = l; l.path = path; if (fine) { l.rail = railOf(l); l.zone = zoneOf(l.rail); } path.forEach(p => { W = Math.min(W, p.x); O = Math.max(O, p.x); S = Math.min(S, p.y); N = Math.max(N, p.y); }); break; }
      }
      if (!leg) throw new Error('Zwischen Punkt ' + i + ' und ' + (i + 1) + ' gibt es keinen Weg übers Wasser' + (shut.bans ? ', der alle Sperrzonen meidet. Setze einen Wegpunkt anders oder schalte „Sperrzonen“ aus.' : '.'));
      legs.push(leg);
    }
    const box = clip(Math.max(12, span * .35), W, latOf(S), O, latOf(N));
    legs.forEach(l => { l.box = [box[0], my(box[1]), box[2], my(box[3])]; });
    return {legs, box, ways, bans, within: shut.within, margin: Math.min(...legs.map(l => l.margin))};
  };
  /* sail: schnellste Route für ein Windmodell. t0 in Unix-Sekunden. null = kommt nicht rechtzeitig an.
     Mit opt.more danach die Route mit den wenigsten Manövern, die höchstens um diesen Prozentsatz länger dauert */
  const sail = async (plan, wind, speed, t0, alive, opt = {}) => {
    const fast = await sailOnce(plan, wind, speed, t0, alive, opt, 0);
    if (!fast || !(opt.more > 0)) return fast;
    const fastest = {turns: fast.turns, end: fast.end}, r = fast.turns ? await sailOnce(plan, wind, speed, t0, alive, opt, opt.more / 100, fast.first) : null;
    return Object.assign(r && r.turns < fast.turns && r.end <= fast.end + (fast.end - t0) * opt.more / 100 ? r : fast, {fastest});
  };
  const sailOnce = async (plan, wind, speed, t0, alive, opt, more, known) => {
    bans = plan.bans; const ship = makeSailor(wind, speed, {...opt, ways: plan.ways}); let turns = 0, first = known;
    const out = [], log = {wind: 0, gust: 0, motor: 0, wave: 0, lost: 0}, track = [{x: plan.legs[0].a.x, y: plan.legs[0].a.y, t: t0, motor: false, kn: 0}], marks = [], lanes = []; let t = t0, state = {tack: 0, slow: 0, was: null};
    for (const leg of plan.legs) {
      ship.path = leg.path; ship.zone = leg.zone || null;
      let {raw, fine} = known || {}; known = null;          // der erste Abschnitt ist beim zweiten Mal schon gerechnet
      if (!fine) { raw = await search(leg, ship, t, alive, state); fine = raw && await polish(leg, ship, t, raw, alive, state); }
      first = first || {raw, fine};
      if (more && fine && fine.turns) {                     // weniger Manöver, solange die Zeit reicht
        const room = (fine.t - t) * more;
        for (let min = 0; min < fine.turns; min++) {
          // das Gitter ist grob: erst nach dem Glätten zählt die Grenze genau
          const way = await search(leg, ship, t, alive, state, {limit: raw.t + room + (fine.t - t) * .03, min, max: fine.turns - 1});
          if (!way) break;
          ship.most = way.turns;
          const calm = await polish(leg, ship, t, way, alive, state);
          if (calm && calm.t <= fine.t + room && calm.turns < fine.turns) { fine = calm; break; }
          min = way.turns;
        }
        ship.most = Infinity;
      }
      if (!fine || !(fine.t < Infinity)) return null;
      turns += fine.turns;
      out.push(...fine.pts.slice(out.length ? 1 : 0)); t = fine.t; state = fine.end;
      log.wind = Math.max(log.wind, fine.log.wind); log.gust = Math.max(log.gust, fine.log.gust); log.motor += fine.log.motor; log.wave = Math.max(log.wave, fine.log.wave); log.lost += fine.log.lost; track.push(...fine.log.track); marks.push(...fine.log.marks); lanes.push(...fine.log.lanes);
    }
    const pts = out.map(p => ({lat: latOf(p.y), lon: p.x})), cross = [];
    // Querungen: Stücke mit weniger als 30 Minuten dazwischen und ähnlichem Bug gehören zusammen. dir: mittlerer Bug
    for (const q of lanes) {
      const c = cross[cross.length - 1];
      if (c && q.t - c.t < 1800 + q.nm * 1200 && Math.abs(turn(q.dir - c.dir)) < 30) { c.dir += turn(q.dir - c.dir) * q.nm / (c.nm + q.nm); c.nm += q.nm; c.t = q.t; c.off = Math.max(c.off, q.off); } else cross.push({...q});
    }
    return {pts, cross, turns, first, start: t0, end: t, wind: log.wind, gust: log.gust, motor: log.motor, wave: log.wave, lost: log.lost, track: track.map(q => ({lat: latOf(q.y), lon: q.x, t: q.t, motor: q.motor, kn: q.kn})), marks: marks.map(q => ({lat: latOf(q.y), lon: q.x, tack: q.tack, dir: q.dir})), nm: pts.slice(1).reduce((s, p, i) => s + nm(pts[i], p), 0)};
  };

  /* Weniger Punkte für den Export: höchstens .02 sm neben der gerechneten Route und nicht näher am Land als sie */
  const sparse = (plan, pts) => {
    bans = plan.bans;
    const ends = plan.legs.flatMap(l => l.ends), q = pts.map(p => ({x: p.lon, y: my(p.lat)}));
    const cut = (i, k) => {
      if (k - i < 2) return [pts[i]];
      const a = q[i], b = q[k]; let far = -1, at = i + 1;
      for (let j = i + 1; j < k; j++) { const d = ptSeg(q[j].x, q[j].y, a.x, a.y, b.x, b.y) * nmPer(q[j].y); if (d > far) { far = d; at = j; } }
      return far <= .02 && free(a.x, a.y, b.x, b.y, plan.margin, ends) ? [pts[i]] : [...cut(i, at), ...cut(at, k)];
    };
    return [...cut(0, pts.length - 1), pts[pts.length - 1]];
  };

  /* ---------- Wind von Open-Meteo ----------
     area: [W, S, O, N] oder Funktion (lon, lat). Ohne area gilt das Modell überall. file: eigene Datei statt Open-Meteo.
     Die Reihenfolge gilt auch fürs Rechnen und für die Liste: erst die lokalen Spezialmodelle, dann vom feinsten zum gröbsten Raster.
     Farben: Fünf genügen, denn gleich gefärbte Modelle gelten nie zusammen. Sie sind auch bei Rot-Grün-Schwäche trennbar. light: Schrift darauf dunkel */
  // DMI und MET Norway rechnen auf einem Lambert-Gitter: Mitte lon0/lat0, Ecke unten links, Ausdehnung in km
  const lambert = (lon0, lat0, corner, w, h) => {
    const n = Math.sin(lat0 * RAD), F = Math.cos(lat0 * RAD) * Math.tan(Math.PI / 4 + lat0 * RAD / 2) ** n / n, r = lat => 6371.229 * F / Math.tan(Math.PI / 4 + lat * RAD / 2) ** n;
    const xy = (lon, lat) => [r(lat) * Math.sin(n * (lon - lon0) * RAD), -r(lat) * Math.cos(n * (lon - lon0) * RAD)], [x0, y0] = xy(...corner);
    return (lon, lat) => { const [x, y] = xy(lon, lat); return x > x0 && y > y0 && x < x0 + w && y < y0 + h; };
  };
  const MODELS = [
    {id: 'poseidon_med', name: 'POSEIDON', color: '#fa2090', from: 'Griechisches Zentrum für Meeresforschung (HCMR)', km: 5.5, area: [18, 32.5, 32, 43], file: 'https://poseidonlas.ath.hcmr.gr/thredds/dodsC/las/forecast/forecastmeteomedmodel', turned: true, note: 'Werte alle 3 Stunden, keine Böen'},
    {id: 'aemet_canarias', name: 'AEMET', color: '#fa2090', from: 'Spanischer Wetterdienst AEMET (HARMONIE-AROME)', km: 2.5, area: [-19.6, 26.4, -12, 30.6], file: 'https://raw.githubusercontent.com/joerguhde/SimpleWindRouting/daten/kanaren.json', note: 'Windstärke aus Farbstufen von gut 5 kn zurückgerechnet'},
    {id: 'metno_nordic', name: 'MET Nordic', color: '#fa2090', from: 'MET Norway', km: 1, meta: 'metno_nordic_pp', area: lambert(15, 63, [1.9185, 52.3027], 1795, 2320)},
    {id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', color: '#0a9bff', light: true, from: 'ItaliaMeteo, ARPAE', km: 2, meta: 'italia_meteo_arpae_icon_2i', area: [3, 33.7, 22, 48.9]},
    {id: 'dmi_harmonie_arome_europe', name: 'HARMONIE', color: '#0a9bff', light: true, from: 'Dänischer Wetterdienst DMI', km: 2, meta: 'dmi_harmonie_arome_europe', area: lambert(-8, 55.5, [-25.422, 39.671], 3810, 3210)},
    {id: 'meteofrance_arome_france', name: 'AROME', color: '#fa2090', from: 'Météo-France', km: 2.5, meta: 'meteofrance_arome_france0025', area: [-12, 37.5, 16, 55.4]},
    {id: 'icon_eu', name: 'ICON-EU', color: '#0f0fee', from: 'Deutscher Wetterdienst', km: 6.5, meta: 'dwd_icon_eu_native', area: [-23.5, 29.5, 62.5, 70.5]},
    {id: 'ecmwf_ifs', name: 'ECMWF', color: '#0a6b0a', from: 'ECMWF (IFS)', km: 9, meta: 'ecmwf_ifs'},
    {id: 'meteofrance_arpege_europe', name: 'ARPEGE', color: '#ff9a00', light: true, from: 'Météo-France', km: 11, meta: 'meteofrance_arpege_europe'}
  ];
  /* Modelle, die den ganzen Ausschnitt abdecken: höchstens fünf, sonst reicht das Abfragelimit nicht */
  const modelsFor = box => {
    const rim = []; for (let i = 0; i <= 8; i++) for (const k of [0, 8]) for (const [a, b] of [[i, k], [k, i]]) rim.push([box[0] + (box[2] - box[0]) * a / 8, box[1] + (box[3] - box[1]) * b / 8]);
    const has = m => !m.area || (typeof m.area === 'function' ? rim.every(p => m.area(...p)) : box[0] >= m.area[0] && box[1] >= m.area[1] && box[2] <= m.area[2] && box[3] <= m.area[3]);
    const list = MODELS.filter(has), italy = list.some(m => m.id === 'italia_meteo_arpae_icon_2i');
    return list.filter(m => !(italy && m.id === 'dmi_harmonie_arome_europe') && !(list.length > 5 && m.id === 'metno_nordic'));   // HARMONIE ist für Atlantik, Nord- und Ostsee gedacht, MET Nordic fällt bei sechs Modellen weg
  };
  const gridOf = (box, max, step) => {
    const w = box[2] - box[0], h = box[3] - box[1];
    while ((Math.ceil(w / step) + 1) * (Math.ceil(h / step) + 1) > max) step *= 1.03;
    const nx = Math.ceil(w / step) + 1, ny = Math.ceil(h / step) + 1, at = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) at.push([box[0] + i * step, box[1] + j * step]);
    return {step, nx, ny, at};
  };
  const askAll = async (url, at, rest, ask) => {
    const jobs = [];
    for (let i = 0; i < at.length; i += 100) {
      const part = at.slice(i, i + 100);
      jobs.push(ask(url + '?latitude=' + part.map(p => p[1].toFixed(4)) + '&longitude=' + part.map(p => p[0].toFixed(4)) + rest +
        '&wind_speed_unit=kn&timeformat=unixtime&forecast_days=7&cell_selection=sea').then(r => Array.isArray(r) ? r : [r]));
    }
    const rows = (await Promise.all(jobs)).flat();
    if (rows.length !== at.length) throw new Error('Open-Meteo hat unvollständige Daten geliefert.');
    return rows;
  };
  /* Wellen und Strömung von Météo-France. Punkte an Land sind leer und bekommen für die Rechnung den Wert des nächsten Seepunkts */
  const loadMarine = async (box, ask) => {
    const {step, nx, ny, at} = gridOf(box, 280, 1 / 12), url = 'https://marine-api.open-meteo.com/v1/marine', n = at.length;
    // nacheinander, weil Open-Meteo nur wenige Abfragen gleichzeitig annimmt
    const waves = await askAll(url, at, '&hourly=wind_wave_height,wind_wave_period,wind_wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction&models=meteofrance_wave', ask);
    const currents = await askAll(url, at, '&hourly=ocean_current_velocity,ocean_current_direction&models=meteofrance_currents', ask);
    const time = waves[0].hourly.time, off = currents[0].hourly.time.indexOf(time[0]);
    let nt = time.length;
    const has = (r, keys, shift) => keys.every(k => r.hourly[k] && r.hourly[k][shift] != null);
    const WK = ['wind_wave_height', 'swell_wave_height', 'wind_wave_period', 'swell_wave_period', 'wind_wave_direction', 'swell_wave_direction'], CK = ['ocean_current_velocity', 'ocean_current_direction'];
    const okW = waves.map(r => has(r, WK, 0)), okC = currents.map(r => off >= 0 && has(r, CK, off));
    if (!okW.some(Boolean) || !okC.some(Boolean)) throw new Error('keine Seedaten');
    waves.forEach((r, i) => { if (okW[i]) while (nt && r.hourly.wind_wave_height[nt - 1] == null) nt--; });
    currents.forEach((r, i) => { if (okC[i]) while (nt && r.hourly.ocean_current_velocity[off + nt - 1] == null) nt--; });
    if (nt < 12) throw new Error('keine Seedaten');
    const nearest = ok => ok.map((good, i) => {
      if (good) return i;
      let best = -1, d = Infinity;
      for (let k = 0; k < n; k++) if (ok[k]) { const e = Math.hypot(k % nx - i % nx, Math.floor(k / nx) - Math.floor(i / nx)); if (e < d) { d = e; best = k; } }
      return best;
    });
    const nw = nearest(okW), nc = nearest(okC), make = () => new Float32Array(nt * n);
    const m = {lon0: box[0], lat0: box[1], step, nx, ny, t0: time[0], nt, hw: make(), tw: make(), dw: make(), hs: make(), ts: make(), ds: make(), cu: make(), cv: make(), sea: make()};
    for (let i = 0; i < n; i++) {
      const h = waves[nw[i]].hourly, c = currents[nc[i]].hourly;
      for (let t = 0; t < nt; t++) {
        const o = t * n + i, kn = c.ocean_current_velocity[off + t] || 0, dir = (c.ocean_current_direction[off + t] || 0) * RAD;
        m.hw[o] = h.wind_wave_height[t] || 0; m.tw[o] = h.wind_wave_period[t] || 0; m.dw[o] = h.wind_wave_direction[t] || 0;
        m.hs[o] = h.swell_wave_height[t] || 0; m.ts[o] = h.swell_wave_period[t] || 0; m.ds[o] = h.swell_wave_direction[t] || 0;
        m.cu[o] = kn * Math.sin(dir); m.cv[o] = kn * Math.cos(dir); m.sea[o] = okW[i] ? 1 : 0;
      }
    }
    return m;
  };
  /* Modell aus eigener Datei (siehe aemet/kanaren.py): Bytes für Wind und Böen in halben Knoten, Richtung gröber in 1/256 Kreis. null, wenn sie veraltet ist */
  const loadFile = async (box, m, ask) => {
    const k = await ask(m.file);
    if (k.v !== 1 || k.t0 + (k.nt - 1) * 3600 < Date.now() / 1000 + 6 * 3600) return null;
    const bytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0)), kn = bytes(k.wind), gust = bytes(k.gust), dir = bytes(k.dir);
    if (kn.length !== k.nt * k.nx * k.ny || gust.length !== kn.length || dir.length !== k.nt * k.dnx * k.dny) return null;
    const i0 = Math.max(0, Math.floor((box[0] - k.lon0) / k.step)), j0 = Math.max(0, Math.floor((box[1] - k.lat0) / k.step)), i1 = Math.min(k.nx - 1, Math.ceil((box[2] - k.lon0) / k.step)), j1 = Math.min(k.ny - 1, Math.ceil((box[3] - k.lat0) / k.step));
    const nx = i1 - i0 + 1, ny = j1 - j0 + 1, n = nx * ny, u = new Float32Array(n * k.nt), v = new Float32Array(n * k.nt), g = new Float32Array(n * k.nt);
    for (let t = 0; t < k.nt; t++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const at = (t * k.ny + j0 + j) * k.nx + i0 + i, o = (t * ny + j) * nx + i, x = (i0 + i) * k.step / k.dstep, y = (j0 + j) * k.step / k.dstep;
      const a = Math.min(x | 0, k.dnx - 2), b = Math.min(y | 0, k.dny - 2), p = x - a, q = y - b; let s = 0, c = 0;
      for (let e = 0; e < 4; e++) { const d = dir[(t * k.dny + b + (e >> 1)) * k.dnx + a + (e & 1)] * Math.PI / 128, w = (e >> 1 ? q : 1 - q) * (e & 1 ? p : 1 - p); s += w * Math.sin(d); c += w * Math.cos(d); }
      const l = Math.hypot(s, c) || 1; u[o] = -kn[at] / 2 * s / l; v[o] = -kn[at] / 2 * c / l; g[o] = gust[at] / 2;
    }
    return {lon0: k.lon0 + i0 * k.step, lat0: k.lat0 + j0 * k.step, step: k.step, nx, ny, t0: k.t0, nt: k.nt, u, v, g, ready: k.ready, every: 6 * 3600};
  };
  /* POSEIDON direkt vom Server des HCMR (OPeNDAP), nur der Ausschnitt. Gedrehtes Gitter um 40 N, 14 O: Zeile i alle 0,05 Grad,
     Spalte j alle 0,1 Grad, ungerade Zeilen um 0,05 Grad versetzt. Schräg betrachtet (p, q) ist das ein Quadratgitter.
     Auch der Wind ist auf das gedrehte Gitter bezogen, anders als dort beschrieben (geprüft gegen MET Norway), und wird auf Nord zurückgedreht */
  const loadTurned = async (box, m) => {
    const {step, nx, ny, at} = gridOf(box, 10000, .05), S = Math.sin(40 * RAD), C = Math.cos(40 * RAD), n = at.length;
    const spot = at.map(([lon, lat]) => {
      const f = lat * RAD, l = (lon - 14) * RAD, s = Math.sin(f), c = Math.cos(f), cl = Math.cos(l);
      const y = (Math.asin(s * C - c * cl * S) / RAD + 16) / .05, x = (Math.atan2(c * Math.sin(l), c * cl * C + s * S) / RAD + 27.5) / .05;
      return [(x + y) / 2, (y - x) / 2, Math.atan2(Math.sin(l) * S, c * C + s * S * cl)];   // zuletzt: Gitter-Nord gegen Nord
    });
    let i0 = 640, i1 = 0, j0 = 550, j1 = 0;
    const near = spot.map(([p, q]) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => {
      const u = Math.floor(p) + a, v = Math.floor(q) + b, i = u + v, j = (u - v - (i & 1)) / 2;
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
      return {i, j, w: (a ? p - Math.floor(p) : 1 - p + Math.floor(p)) * (b ? q - Math.floor(q) : 1 - q + Math.floor(q))};
    }));
    if (i0 < 0 || j0 < 0 || i1 > 640 || j1 > 550) return null;
    const cut = '[0:1:36][' + i0 + ':1:' + i1 + '][' + j0 + ':1:' + j1 + ']', r = await fetch(m.file + '.dods?' + encodeURIComponent('time,x_wind10' + cut + ',y_wind10' + cut));
    if (!r.ok) return null;
    // Antwort: Beschreibung als Text, dann je Größe zweimal die Anzahl und die Werte als Float32
    const raw = await r.arrayBuffer(), text = new TextDecoder('latin1').decode(new Uint8Array(raw, 0, Math.min(2000, raw.byteLength))), mark = text.indexOf('\nData:\n'), data = new DataView(raw), got = {};
    let o = mark + 7;
    for (const [, name] of text.slice(0, mark).matchAll(/Float32 (\w+)\[/g)) { const len = data.getUint32(o), a = new Float32Array(len); o += 8; for (let k = 0; k < len; k++, o += 4) a[k] = data.getFloat32(o); got[name] = a; }
    const {time, x_wind10: X, y_wind10: Y} = got, W = j1 - j0 + 1, A = W * (i1 - i0 + 1), t0 = Date.UTC(2001, 0, 1) / 1000 + time[0] * 3600, nt = time[time.length - 1] - time[0] + 1;
    if (X.length !== time.length * A || Y.length !== X.length || t0 + (nt - 1) * 3600 < Date.now() / 1000 + 6 * 3600) return null;
    const u = new Float32Array(n * nt), v = new Float32Array(n * nt);
    for (let t = 0, k = 0; t < nt; t++) {                    // zwischen den Zeitpunkten gleichmäßig
      while (time[k + 1] - time[0] < t) k++;
      const f = (t - time[k] + time[0]) / (time[k + 1] - time[k]);
      for (let e = 0; e < n; e++) {
        let a = 0, b = 0;
        for (const c of near[e]) { const z = (c.i - i0) * W + c.j - j0; a += c.w * (X[k * A + z] * (1 - f) + X[(k + 1) * A + z] * f); b += c.w * (Y[k * A + z] * (1 - f) + Y[(k + 1) * A + z] * f); }
        if (!(Math.abs(a) < 200 && Math.abs(b) < 200)) return null;   // fehlende Werte
        const r = spot[e][2], s = Math.sin(r), c = Math.cos(r); u[t * n + e] = (a * c + b * s) * 1.94384; v[t * n + e] = (b * c - a * s) * 1.94384;
      }
    }
    return {lon0: box[0], lat0: box[1], step, nx, ny, t0, nt, u, v, g: null, run: t0, every: 24 * 3600};
  };
  const loadWind = async (box, ask) => {
    const all = modelsFor(box), list = all.filter(m => !m.file), own = all.filter(m => m.file);
    // ohne diese Dateien geht es auch: höchstens 45 Sekunden warten
    const files = Promise.all(own.map(m => Promise.race([m.turned ? loadTurned(box, m) : loadFile(box, m, ask), new Promise(ok => setTimeout(ok, 45000, null))]).catch(() => null)));
    const marine = loadMarine(box, ask).catch(() => null);  // ohne Wellen und Strömung geht es auch
    // mit Böen zählt jeder Punkt als 1,5 Abfragen, erlaubt sind 600 je Minute
    const {step, nx, ny, at} = gridOf(box, 380, .0625);
    const wait = askAll('https://api.open-meteo.com/v1/forecast', at, '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=' + list.map(m => m.id), ask);
    // Angaben zum letzten Modelllauf; ohne sie geht es auch
    const metas = wait.then(() => Promise.all(list.map(m => ask('https://api.open-meteo.com/data/' + m.meta + '/static/meta.json').catch(() => null))), () => []);
    const rows = await wait, info = await metas;
    const time = rows[0].hourly.time, models = {};
    for (const {id} of list) {
      const cols = rows.map(r => [r.hourly['wind_speed_10m_' + id], r.hourly['wind_direction_10m_' + id]]);
      if (cols.some(c => !c[0] || !c[1])) continue;          // deckt den Ausschnitt nicht ganz ab
      let nt = 0; while (nt < time.length && cols.every(c => c[0][nt] != null && c[1][nt] != null)) nt++;
      if (nt < 12) continue;
      const u = new Float32Array(nt * at.length), v = new Float32Array(nt * at.length);
      cols.forEach(([kn, dir], k) => { for (let t = 0; t < nt; t++) { u[t * at.length + k] = -kn[t] * Math.sin(dir[t] * RAD); v[t * at.length + k] = -kn[t] * Math.cos(dir[t] * RAD); } });
      // Böen gelten für die Zeit davor, darum können am Anfang Werte fehlen: dann zählt der nächste
      const gusts = rows.map(r => r.hourly['wind_gusts_10m_' + id]);
      let g = null;
      if (gusts.every(c => c && c.slice(0, nt).filter(x => x != null).length >= nt * .8)) {
        g = new Float32Array(nt * at.length);
        gusts.forEach((c, k) => { let next = null; for (let t = nt - 1; t >= 0; t--) { if (c[t] != null) next = c[t]; g[t * at.length + k] = Math.max(next ?? 0, cols[k][0][t]); } });
      }
      models[id] = {lon0: box[0], lat0: box[1], step, nx, ny, t0: time[0], nt, u, v, g};
      const x = info[list.findIndex(m => m.id === id)];
      if (x) Object.assign(models[id], {run: x.last_run_initialisation_time, ready: x.last_run_availability_time, every: x.update_interval_seconds});
    }
    (await files).forEach((w, i) => { if (w) models[own[i].id] = w; });
    if (!Object.keys(models).length) throw new Error('Für diesen Ausschnitt gibt es keinen vollständigen Wind.');
    return {version: 3, box, fetched: Date.now(), models, marine: await marine, missing: own.filter(m => !models[m.id]).map(m => m.name)};
  };
  return {loadTurned, AREAS, MODELS, modelsFor, makeRules, plan, sail, reefs, sparse, loadWind, prepareSea, windAt, waveAt, currentAt, dark, makeSpeed, makeSailor, nm, my, latOf, free, inLand, loadLand};
})();
if (typeof module !== 'undefined') module.exports = Routing;
