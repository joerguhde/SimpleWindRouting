// Rechenkern ohne Browser: feste Fälle gegen kern.json vergleichen
const fs = require('fs'), path = require('path'), D = require('./daten'), R = require('../routing.js');
const FILE = path.join(__dirname, 'kern.json'), T0 = Date.UTC(2026, 0, 1) / 1000, RAD = Math.PI / 180, on = () => true;
const get = async u => JSON.parse(fs.readFileSync(path.join(__dirname, '..', u)));
const grid = (box, step, nt, keys, fill) => {
  const nx = Math.ceil((box[2] - box[0]) / step) + 1, ny = Math.ceil((box[3] - box[1]) / step) + 1, g = {lon0: box[0], lat0: box[1], step, nx, ny, t0: T0, nt};
  keys.forEach(k => { g[k] = new Float32Array(nt * nx * ny); });
  for (let t = 0; t < nt; t++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) fill(g, (t * ny + j) * nx + i, box[1] + j * step, box[0] + i * step, t);
  return g;
};
const makeWind = (box, kn, dir) => grid(box, .125, 168, ['u', 'v', 'g'], (g, o, lat, lon, t) => {
  const [k, d] = D.wind(lat, lon, t, kn, dir); g.u[o] = -k * Math.sin(d * RAD); g.v[o] = -k * Math.cos(d * RAD); g.g[o] = k * 1.3;
});
const makeSea = box => grid(box, .25, 168, ['hw', 'tw', 'dw', 'hs', 'ts', 'ds', 'cu', 'cv', 'sea'], (g, o) => {
  const s = D.sea, a = s.ocean_current_direction * RAD;
  g.hw[o] = s.wind_wave_height; g.tw[o] = s.wind_wave_period; g.dw[o] = s.wind_wave_direction; g.hs[o] = s.swell_wave_height; g.ts[o] = s.swell_wave_period; g.ds[o] = s.swell_wave_direction;
  g.cu[o] = s.ocean_current_velocity * Math.sin(a); g.cv[o] = s.ocean_current_velocity * Math.cos(a); g.sea[o] = 1;
});
const SET = {
  einfach: [{more: 0}, false], manöver: [{more: 3}, false],
  flaute: [{more: 3, motor: {limit: 3, after: 1800, kn: 6}}, false, 4],   // 4 kn Wind statt 14
  alles: [{more: 3, gust: true, night: 60, motor: {limit: 3, after: 1800, kn: 6}}, true]
};
const FAST = [['Split–Vis', 130, 'alles'], ['Lavrio–Paros', 308, 'manöver'], ['Split–Vis', 130, 'flaute']];
const FULL = Object.keys(D.routes).flatMap(n => [130, 308].flatMap(d => ['einfach', 'manöver', 'alles'].map(s => [n, d, s]))).concat([['Split–Vis', 130, 'flaute'], ['Lavrio–Paros', 308, 'flaute']]);

module.exports = async (full, renew) => {
  const speed = R.makeSpeed(D.polar), plans = {}, now = {}, bad = [];
  const track = kn => kn.map((k, i) => ({kn: k, t: i * 3600, motor: false}));
  // Reffen ab 15 und 20 kn, Ausreffen 2 kn darunter
  const reef = R.reefs(track([0, 14.9, 15, 19.9, 20, 18, 17.9, 13, 12.9]), 15, 20).join('');
  if (reef !== '001122110') bad.push('Reffstufen: ' + reef + ' statt 001122110');
  for (const [name, dir, set] of full ? FULL : FAST) {
    const plan = plans[name] ||= await R.plan(D.routes[name].map(([lat, lon]) => ({lat, lon})), get, on), [opt, sea, kn = 14] = SET[set], wind = makeWind(plan.box, kn, dir);
    const r = await R.sail(plan, wind, speed, T0 + 1800, on, {...opt, sea: sea ? R.prepareSea(makeSea(plan.box), 11.69, 100) : null}), key = [name, dir, set].join(' ');
    if (!r) { bad.push(key + ': keine Route'); continue; }
    now[key] = {h: +((r.end - r.start) / 3600).toFixed(3), sm: +r.nm.toFixed(2), man: r.turns, motor: +(r.motor / 3600).toFixed(2)};
    if (r.marks.length !== r.turns) bad.push(key + ': ' + r.marks.length + ' Zeichen für ' + r.turns + ' Manöver');
    if (r.fastest && r.end - r.start > (r.fastest.end - r.start) * (1 + opt.more / 100) + 1) bad.push(key + ': länger als erlaubt');
    // Export: weniger Punkte, gleicher Anfang und Schluss, höchstens .02 sm daneben
    const few = R.sparse(plan, r.pts);
    const off = Math.max(...r.pts.map(p => Math.min(...few.slice(1).map((b, i) => {
      const a = few[i], x = b.lon - a.lon, y = R.my(b.lat) - R.my(a.lat), u = p.lon - a.lon, v = R.my(p.lat) - R.my(a.lat), f = Math.max(0, Math.min(1, (u * x + v * y) / (x * x + y * y)));
      return Math.hypot(u - f * x, v - f * y) * 60 * Math.cos(p.lat * RAD);
    }))));
    if (few.length >= r.pts.length || few[0] !== r.pts[0] || few.at(-1) !== r.pts.at(-1) || off > .0201) bad.push(key + ': Export mit ' + few.length + ' von ' + r.pts.length + ' Punkten, ' + off.toFixed(3) + ' sm daneben');
    // Der Wind auf der Route ist derselbe, den die Windfahnen zeigen
    for (let i = 1; i < r.track.length; i++) {
      const a = r.track[i - 1], b = r.track[i], w = R.windAt(wind, (a.lat + b.lat) / 2, (a.lon + b.lon) / 2, (a.t + b.t) / 2, !!opt.gust);
      if (w && Math.abs(w.kn - b.kn) > 1) { bad.push(key + ': Wind der Route ' + b.kn.toFixed(1) + ' kn, Windfahne ' + w.kn.toFixed(1) + ' kn'); break; }
    }
  }
  /* Verkehrstrennung und Sperrzonen: auf der Strecke Split–Vis liegen zwei Einbahnwege quer und eine Sperrzone im Weg */
  const zone = s => ({p: [[1618000, 4312000, 12000, 0, 0, 5000, -12000, 0, 0, -5000]], n: 'Probe', s}), pts = D.routes['Split–Vis'].map(([lat, lon]) => ({lat, lon})), day = 864e5, both = {tss: true, stop: true};
  const rules = (list, on = both) => R.makeRules({...D.zones, stop: list}, on, T0 * 1000, T0 * 1000 + 7 * day), count = r => r ? r.stop.length : 0;
  if (count(rules([zone([1201, 115])])) !== 1 || count(rules([zone([401, 710])])) !== 0 || count(rules([zone()], {tss: true})) !== 0 || rules([zone()], {}) !== null) bad.push('Zonen: Zeitraum oder Haken falsch');
  const hits = p => p.some((b, i) => { if (!i) return false; const a = p[i - 1]; for (let k = 0; k <= 50; k++) { const y = a.lat + (b.lat - a.lat) * k / 50, x = a.lon + (b.lon - a.lon) * k / 50; if (x > 16.18 && x < 16.3 && y > 43.12 && y < 43.17) return true; } return false; });
  const skew = p => Math.max(0, ...p.slice(1).map((b, i) => { const a = p[i], y = (a.lat + b.lat) / 2, x = (a.lon + b.lon) / 2; return y > 43.2 && y < 43.42 && x > 16.1 && x < 16.4 ? Math.atan2(Math.abs(b.lon - a.lon) * Math.cos(y * RAD), Math.abs(b.lat - a.lat)) / RAD : 0; }));
  for (const [kn, dir, sail] of [[14, 130, {}], [14, 200, {motor: {limit: 3, after: 1800, kn: 6}}], [4, 120, {motor: {limit: 3, after: 1800, kn: 6}}]]) {
    const plan = await R.plan(pts, get, on, rules([zone()])), r = await R.sail(plan, makeWind(plan.box, kn, dir), speed, T0 + 1800, on, {more: 3, ...sail}), key = 'Zonen ' + dir + '/' + kn;
    if (!r) { bad.push(key + ': keine Route'); continue; }
    if (hits(r.pts)) bad.push(key + ': Route durch die Sperrzone');
    if (skew(r.pts) > 10.5 || r.cross.some(c => c.off > 10)) bad.push(key + ': quert ' + skew(r.pts).toFixed(1) + '° schief');
    if (skew(r.pts) && !r.cross.length) bad.push(key + ': Querung nicht gemeldet');
  }
  const free = await R.plan(pts, get, on), inner = await R.plan([pts[0], {lat: 43.14, lon: 16.24}], get, on, rules([zone()]));
  if (!hits(free.legs[0].path.map(q => ({lat: R.latOf(q.y), lon: q.x})))) bad.push('Zonen: Probe liegt nicht im Weg');
  if (inner.within.length !== 1 || inner.within[0].at !== 1) bad.push('Zonen: Wegpunkt in der Sperrzone nicht gemeldet');
  /* POSEIDON: erfundener Wind, überall 12 kn aus 300 Grad, auf dem gedrehten Gitter und im Format des Servers. Zurück muss derselbe Wind kommen */
  const real = global.fetch, S = Math.sin(40 * RAD), C = Math.cos(40 * RAD), hour = Math.floor((Date.now() - Date.UTC(2001, 0, 1)) / 864e5) * 24;
  global.fetch = async url => {
    const [i0, i1, j0, j1] = decodeURIComponent(url).match(/x_wind10\[0:1:36\]\[(\d+):1:(\d+)\]\[(\d+):1:(\d+)\]/).slice(1).map(Number), W = j1 - j0 + 1, H = i1 - i0 + 1, x = [], y = [];
    for (let t = 0; t < 37; t++) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = (-16 + .05 * i) * RAD, b = (-27.5 + .1 * j + (i % 2 ? .05 : 0)) * RAD, lat = Math.asin(Math.sin(a) * C + Math.cos(a) * Math.cos(b) * S), l = Math.atan2(Math.cos(a) * Math.sin(b), Math.cos(a) * Math.cos(b) * C - Math.sin(a) * S);
      const to = 120 * RAD - Math.atan2(Math.sin(l) * S, Math.cos(lat) * C + Math.sin(lat) * S * Math.cos(l)); x.push(12 / 1.94384 * Math.sin(to)); y.push(12 / 1.94384 * Math.cos(to));
    }
    const head = Buffer.from(`Dataset {\n    Float32 time[time = 37];\n    Float32 x_wind10[time = 37][ni = ${H}][nj = ${W}];\n    Float32 y_wind10[time = 37][ni = ${H}][nj = ${W}];\n} test;\n\nData:\n`);
    const pack = a => { const o = Buffer.alloc(8 + a.length * 4); o.writeUInt32BE(a.length, 0); o.writeUInt32BE(a.length, 4); a.forEach((z, k) => o.writeFloatBE(z, 8 + k * 4)); return o; };
    return new Response(Buffer.concat([head, pack(Array.from({length: 37}, (_, k) => hour + k * 3)), pack(x), pack(y)]));
  };
  const greek = await R.loadTurned([23, 36, 27, 39], R.MODELS.find(m => m.turned)).catch(e => { bad.push('POSEIDON: ' + e.message); });
  global.fetch = real;
  if (greek) for (const [lat, lon, h] of [[36, 23, 0], [37.31, 25.17, 7], [39, 27, 100]]) { const w = R.windAt(greek, lat, lon, greek.t0 + h * 3600); if (!w || Math.abs(w.kn - 12) > .02 || Math.abs(w.dir - 300) > .1) bad.push('POSEIDON: Wind ' + JSON.stringify(w) + ' statt 12 kn aus 300 Grad'); }
  else if (!bad.length) bad.push('POSEIDON: keine Daten');
  if (!R.modelsFor([23, 36, 27, 39]).some(m => m.turned) || R.modelsFor([10, 54, 13, 56]).some(m => m.turned)) bad.push('POSEIDON: falsches Gebiet');
  /* Modelle im selben Ausschnitt haben verschiedene Farben */
  for (let x = -24; x < 42; x++) for (let y = 27; y < 71; y++) { const m = R.modelsFor([x, y, x + 1, y + .7]); if (new Set(m.map(a => a.color)).size < m.length) { bad.push('Gleiche Farbe bei ' + m.map(a => a.name)); x = y = 99; } }
  /* Reihenfolge: lokales Spezialmodell, dann vom feinsten zum gröbsten Raster, höchstens fünf */
  for (const [name, box, want] of [['Ägäis', [23, 36, 27, 39], 'POSEIDON,ICON-EU,ECMWF,ARPEGE'], ['Kanaren', [-16, 27.5, -14, 29], 'AEMET,ECMWF,ARPEGE'], ['Adria', [15, 42, 17, 44], 'ICON-2I,ICON-EU,ECMWF,ARPEGE'], ['Kiel', [10, 54, 12, 55], 'HARMONIE,AROME,ICON-EU,ECMWF,ARPEGE'], ['Oslofjord', [10, 58, 11, 59], 'MET Nordic,HARMONIE,ICON-EU,ECMWF,ARPEGE']]) {
    const got = R.modelsFor(box).map(m => m.name).join(); if (got !== want) bad.push('Modelle ' + name + ': ' + got + ' statt ' + want);
  }
  if (renew) { fs.writeFileSync(FILE, '{\n' + Object.entries(now).map(([k, x]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(x)).join(',\n') + '\n}\n'); return bad; }
  const old = JSON.parse(fs.readFileSync(FILE));
  for (const k in now) if (JSON.stringify(old[k]) !== JSON.stringify(now[k])) bad.push(k + ': bisher ' + JSON.stringify(old[k]) + ', jetzt ' + JSON.stringify(now[k]));
  return bad;
};
