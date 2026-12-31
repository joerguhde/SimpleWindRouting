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
  if (renew) { fs.writeFileSync(FILE, '{\n' + Object.entries(now).map(([k, x]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(x)).join(',\n') + '\n}\n'); return bad; }
  const old = JSON.parse(fs.readFileSync(FILE));
  for (const k in now) if (JSON.stringify(old[k]) !== JSON.stringify(now[k])) bad.push(k + ': bisher ' + JSON.stringify(old[k]) + ', jetzt ' + JSON.stringify(now[k]));
  return bad;
};
