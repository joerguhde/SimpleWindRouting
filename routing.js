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
     Kacheln land/<lon>_<lat>.json (1 Grad): Ringe, delta-kodiert in 1e-5 Grad ab Kachelecke */
  const AREAS = [[-19, 27, -13, 30], [5, 34, 31, 47]];
  const areaOf = pts => AREAS.find(a => pts.every(p => p.lon > a[0] && p.lon < a[2] && p.lat > a[1] && p.lat < a[3]));
  const CELL = .02, tiles = new Map(), grid = new Map();
  const cellKey = (cx, cy) => (cx + 50000) * 200000 + cy + 50000;
  const loadTile = (x, y, get) => {
    const key = x + '_' + y;
    if (!tiles.has(key)) {
      const job = get('land/' + key + '.json').then(rings => {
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
        const c = grid.get(cellKey(cx, cy));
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
  const makeSpeed = polar => {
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
      tab[i * TA + a] = s;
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
    f.best = (w, a) => { const i = Math.min(Math.round(w * 2), TW - 1); return f(w, Math.min(Math.max(a, up[i]), down[i])); };
    f.max = tab.reduce((m, x) => Math.max(m, x), 0);
    return f;
  };

  /* ---------- Fahrzeit ----------
     wind: {lon0, lat0, step, nx, ny, t0, nt, u, v}, stündlich, kn. Ohne wind: konstante Fahrt (nur Wegsuche) */
  const TACK = 60;                                          // Sekunden je Wende oder Halse
  /* opt: {gust: mit Böen statt mittlerem Wind rechnen, motor: {limit kn, after s, kn} oder null}
     Der Motor läuft, sobald die mögliche Fahrt unter Segeln after Sekunden lang unter limit lag, und geht aus, wenn sie wieder darüber liegt.
     Maßgeblich ist der Kurs entlang des kürzesten Wegs (s.path), sonst lohnten sich Umwege, nur damit der Motor anspringt */
  const makeSailor = (wind, speed, opt = {}) => {
    const motor = opt.motor || null, end = wind ? wind.t0 + (wind.nt - 1) * 3600 : Infinity;
    const vmax = wind ? Math.max(speed.max, motor ? motor.kn : 0) : 6;
    const s = {vmax, end, tack: 0, slow: 0, log: null, path: null};
    // Zeit nach der Strecke; setzt s.tack (+1 / -1 = Wind von Steuerbord / Backbord, 0 = Motor) und s.slow (Sekunden unter der Grenze)
    s.go = (x1, y1, x2, y2, t, tack, slow) => {
      const dx = x2 - x1, dy = y2 - y1, nm = Math.hypot(dx, dy) * nmPer((y1 + y2) / 2);
      if (!wind) { s.tack = 0; return t + nm / vmax * 3600; }
      const course = Math.atan2(dx, dy) / RAD;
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
        const part = Math.min(2, nm - done), f = (done + part / 2) / nm;
        const px = Math.min(Math.max((x1 + dx * f - wind.lon0) / wind.step, 0), wind.nx - 1.001);
        const py = Math.min(Math.max((latOf(y1 + dy * f) - wind.lat0) / wind.step, 0), wind.ny - 1.001);
        const pt = Math.max((t - wind.t0) / 3600, 0), it = Math.min(pt | 0, wind.nt - 2), ft = pt - it;
        const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, o = it * wind.nx * wind.ny + iy * wind.nx + ix, r = wind.nx, q = wind.nx * wind.ny;
        const mix = g => ((g[o] * (1 - fx) + g[o + 1] * fx) * (1 - fy) + (g[o + r] * (1 - fx) + g[o + r + 1] * fx) * fy) * (1 - ft) +
          ((g[o + q] * (1 - fx) + g[o + q + 1] * fx) * (1 - fy) + (g[o + q + r] * (1 - fx) + g[o + q + r + 1] * fx) * fy) * ft;
        const u = mix(wind.u), v = mix(wind.v), mean = Math.hypot(u, v), w = opt.gust ? Math.max(mean, mix(wind.g)) : mean;
        let a = Math.atan2(-u, -v) / RAD - course;          // Richtung, aus der es weht, relativ zum Bug
        a = ((a + 540) % 360) - 180;
        const abs = Math.abs(a), weak = motor && speed.best(w, Math.abs((Math.atan2(-u, -v) / RAD - way + 900) % 360 - 180)) < motor.limit;
        if (!weak) slow = 0;
        const engine = weak && slow >= motor.after - 1;
        let kn, left = 1800;                                // höchstens 30 Minuten mit demselben Wind
        if (engine) { kn = motor.kn; tack = 0; } else {
          const now = a >= 0 ? 1 : -1;
          if (tack && now !== tack && abs < 175) t += TACK;
          tack = now; kn = speed(w, abs);
          if (weak) left = Math.min(left, motor.after - slow);
        }
        if (kn < .05) left = Math.min(left, 900);           // Flaute: warten
        const go = kn < .05 ? 0 : Math.min(part, kn * left / 3600), dt = go ? go / kn * 3600 : left;
        if (s.log) { s.log.wind = Math.max(s.log.wind, mean); if (wind.g) s.log.gust = Math.max(s.log.gust, mix(wind.g)); if (engine) s.log.motor += dt; }
        t += dt; done += go;
        if (s.log) s.log.track.push({x: x1 + dx * done / nm, y: y1 + dy * done / nm, t, motor: !!engine});
        if (weak && !engine) slow += dt;
      }
      s.tack = tack; s.slow = slow;
      return t > end ? Infinity : t;
    };
    return s;
  };

  /* Wind an einem Ort: {kn, dir} oder null außerhalb von Ausschnitt und Vorhersage */
  const windAt = (w, lat, lon, t, gust) => {
    const px = (lon - w.lon0) / w.step, py = (lat - w.lat0) / w.step, pt = (t - w.t0) / 3600;
    if (px < 0 || py < 0 || pt < 0 || px > w.nx - 1 || py > w.ny - 1 || pt > w.nt - 1 || gust && !w.g) return null;
    const ix = Math.min(px | 0, w.nx - 2), iy = Math.min(py | 0, w.ny - 2), it = Math.min(pt | 0, w.nt - 2), fx = px - ix, fy = py - iy, ft = pt - it;
    const mix = g => { let sum = 0; for (let k = 0; k < 8; k++) sum += g[((it + (k >> 2)) * w.ny + iy + (k >> 1 & 1)) * w.nx + ix + (k & 1)] * (k >> 2 ? ft : 1 - ft) * (k >> 1 & 1 ? fy : 1 - fy) * (k & 1 ? fx : 1 - fx); return sum; };
    const u = mix(w.u), v = mix(w.v), mean = Math.hypot(u, v);
    return {kn: gust ? Math.max(mean, mix(w.g)) : mean, dir: (Math.atan2(-u, -v) / RAD + 360) % 360};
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
  /* leg: {a, b, margin, ends, box, cache}; Ergebnis: Punkte oder null */
  const search = async (leg, sailor, t0, alive, init = {tack: 0, slow: 0}) => {
    const {a, b, margin, ends, box, cache} = leg;
    const scale = nmPer((a.y + b.y) / 2), len = Math.hypot(b.x - a.x, b.y - a.y);
    const H = Math.min(4, Math.max(.15, len * scale / 60)) / scale;
    const K = Math.max(0, Math.min(7, Math.ceil(Math.log2(H * scale / .06)))), U = H / 2 ** K, full = 2 ** K;
    const N = 2 ** 20, id = (i, j) => (i + N) * 2 * N + j + N;
    const cosMin = Math.min(nmPer(box[1]), nmPer(box[3])), h = (x, y) => Math.hypot(b.x - x, b.y - y) * cosMin / sailor.vmax * 3600;
    const best = new Map(), open = heap(), GOAL = -1;
    const start = {i: 0, j: 0, x: a.x, y: a.y, t: t0, tack: init.tack, slow: init.slow, from: null, key: id(0, 0) * 3 + init.tack + 1};
    best.set(start.key, t0); open.push(t0 + h(a.x, a.y), start);
    let tick = performance.now();
    while (open.size) {
      if (performance.now() - tick > 40) { await pause(); if (!alive()) return null; tick = performance.now(); }
      const n = open.pop();
      if (n.t > best.get(n.key)) continue;
      if (n.key === GOAL) { const out = []; for (let p = n; p; p = p.from) out.push({x: p.x, y: p.y}); return out.reverse(); }
      const da = Math.hypot(n.x - a.x, n.y - a.y), db = Math.hypot(n.x - b.x, n.y - b.y), nid = id(n.i, n.j);
      const reach = (key, i, j, x, y, ck) => {
        let ok = cache.get(ck);
        if (ok === undefined) { ok = free(n.x, n.y, x, y, margin, ends); cache.set(ck, ok); }
        if (!ok) return;
        const t = sailor.go(n.x, n.y, x, y, n.t, n.tack, n.slow);
        if (t === Infinity) return;
        const k = key === GOAL ? GOAL : key * 3 + sailor.tack + 1, old = best.get(k);
        if (old !== undefined && old <= t) return;
        best.set(k, t); open.push(t + (key === GOAL ? 0 : h(x, y)), {i, j, x, y, t, tack: sailor.tack, slow: sailor.slow, from: n, key: k});
      };
      if (db < 5 * H) reach(GOAL, 0, 0, b.x, b.y, nid * 400 + 399);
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
  /* Glätten: überflüssige Knicke entfernen und die übrigen verschieben, solange es schneller wird */
  const polish = async (leg, sailor, t0, pts, alive, init) => {
    const {margin, ends} = leg, ok = (p, q) => free(p.x, p.y, q.x, q.y, margin, ends);
    const run = list => { let t = t0, k = init.tack, w = init.slow; for (let i = 1; i < list.length; i++) { t = sailor.go(list[i - 1].x, list[i - 1].y, list[i].x, list[i].y, t, k, w); if (t === Infinity) return t; k = sailor.tack; w = sailor.slow; } return t; };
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
    sailor.log = {wind: 0, gust: 0, motor: 0, track: []};
    const t = run(pts), end = {tack: sailor.tack, slow: sailor.slow}, log = sailor.log; sailor.log = null;
    return {pts, t, end, log};
  };

  /* ---------- Planung ----------
     plan: Weg übers Wasser ohne Wind. Legt Ausschnitt und Landabstand je Abschnitt fest */
  const MARGINS = [.3, .1, 0];
  const nm = (p, q) => { const y1 = my(p.lat), y2 = my(q.lat); return Math.hypot(q.lon - p.lon, y2 - y1) * nmPer((y1 + y2) / 2); };
  const plan = async (pts, get, alive) => {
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
    const ship = makeSailor(null), legs = []; let W = Infinity, S = Infinity, O = -Infinity, N = -Infinity;
    for (let i = 1; i < pts.length; i++) {
      let leg = null;
      for (const margin of MARGINS) {
        const l = {a: ends[i - 1], b: ends[i], margin, ends: [ends[i - 1], ends[i]], box: [big[0], my(big[1]), big[2], my(big[3])], cache: new Map()};
        const raw = await search(l, ship, 0, alive), fine = raw && await polish(l, ship, 0, raw, alive, {tack: 0, slow: 0});
        if (!alive()) return null;
        const path = fine && fine.pts;
        if (path) { leg = l; l.path = path; path.forEach(p => { W = Math.min(W, p.x); O = Math.max(O, p.x); S = Math.min(S, p.y); N = Math.max(N, p.y); }); break; }
      }
      if (!leg) throw new Error('Zwischen Punkt ' + i + ' und ' + (i + 1) + ' gibt es keinen Weg übers Wasser.');
      legs.push(leg);
    }
    const box = clip(Math.max(12, span * .35), W, latOf(S), O, latOf(N));
    legs.forEach(l => { l.box = [box[0], my(box[1]), box[2], my(box[3])]; });
    return {legs, box, margin: Math.min(...legs.map(l => l.margin))};
  };
  /* sail: schnellste Route für ein Windmodell. t0 in Unix-Sekunden. null = kommt nicht rechtzeitig an */
  const sail = async (plan, wind, speed, t0, alive, opt) => {
    const ship = makeSailor(wind, speed, opt), out = [], log = {wind: 0, gust: 0, motor: 0}, track = [{x: plan.legs[0].a.x, y: plan.legs[0].a.y, t: t0, motor: false}]; let t = t0, state = {tack: 0, slow: 0};
    for (const leg of plan.legs) {
      ship.path = leg.path;
      const raw = await search(leg, ship, t, alive, state);
      const fine = raw && await polish(leg, ship, t, raw, alive, state);
      if (!fine || fine.t === Infinity) return null;
      out.push(...fine.pts.slice(out.length ? 1 : 0)); t = fine.t; state = fine.end;
      log.wind = Math.max(log.wind, fine.log.wind); log.gust = Math.max(log.gust, fine.log.gust); log.motor += fine.log.motor; track.push(...fine.log.track);
    }
    const pts = out.map(p => ({lat: latOf(p.y), lon: p.x}));
    return {pts, start: t0, end: t, wind: log.wind, gust: log.gust, motor: log.motor, track: track.map(q => ({lat: latOf(q.y), lon: q.x, t: q.t, motor: q.motor})), nm: pts.slice(1).reduce((s, p, i) => s + nm(pts[i], p), 0)};
  };

  /* ---------- Wind von Open-Meteo ---------- */
  const MODELS = [
    {id: 'icon_eu', name: 'ICON-EU', color: '#1553c4', from: 'Deutscher Wetterdienst', km: 6.5, meta: 'dwd_icon_eu_native'},
    {id: 'ecmwf_ifs', name: 'ECMWF', color: '#0b7a3b', from: 'ECMWF (IFS)', km: 9, meta: 'ecmwf_ifs'},
    {id: 'meteofrance_arpege_europe', name: 'ARPEGE', color: '#d45500', from: 'Météo-France', km: 11, meta: 'meteofrance_arpege_europe'},
    {id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', color: '#111111', from: 'ItaliaMeteo, ARPAE', km: 2, meta: 'italia_meteo_arpae_icon_2i'},
    {id: 'meteofrance_arome_france', name: 'AROME', color: '#00828f', from: 'Météo-France', km: 2.5, meta: 'meteofrance_arome_france0025'}
  ];
  const loadWind = async (box, ask) => {
    const w = box[2] - box[0], h = box[3] - box[1];
    let step = .0625; while ((Math.ceil(w / step) + 1) * (Math.ceil(h / step) + 1) > 380) step *= 1.03;  // mit Böen zählt jeder Punkt als 1,5 Abfragen, erlaubt sind 600 je Minute
    const nx = Math.ceil(w / step) + 1, ny = Math.ceil(h / step) + 1, at = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) at.push([box[0] + i * step, box[1] + j * step]);
    const jobs = [];
    for (let i = 0; i < at.length; i += 100) {
      const part = at.slice(i, i + 100);
      jobs.push(ask('https://api.open-meteo.com/v1/forecast?latitude=' + part.map(p => p[1].toFixed(4)) + '&longitude=' + part.map(p => p[0].toFixed(4)) +
        '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=' + MODELS.map(m => m.id) + '&wind_speed_unit=kn&timeformat=unixtime&forecast_days=7&cell_selection=sea')
        .then(r => Array.isArray(r) ? r : [r]));
    }
    // Angaben zum letzten Modelllauf; ohne sie geht es auch
    const metas = Promise.all(MODELS.map(m => ask('https://api.open-meteo.com/data/' + m.meta + '/static/meta.json').catch(() => null)));
    const rows = (await Promise.all(jobs)).flat(), info = await metas;
    if (rows.length !== at.length) throw new Error('Open-Meteo hat unvollständige Daten geliefert.');
    const time = rows[0].hourly.time, models = {};
    for (const {id} of MODELS) {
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
      const x = info[MODELS.findIndex(m => m.id === id)];
      if (x) Object.assign(models[id], {run: x.last_run_initialisation_time, ready: x.last_run_availability_time, every: x.update_interval_seconds});
    }
    if (!Object.keys(models).length) throw new Error('Für diesen Ausschnitt gibt es keinen vollständigen Wind.');
    return {version: 2, box, fetched: Date.now(), models};
  };
  return {MODELS, plan, sail, loadWind, windAt, makeSpeed, makeSailor, nm, my, latOf, free, inLand, loadLand};
})();
if (typeof module !== 'undefined') module.exports = Routing;
