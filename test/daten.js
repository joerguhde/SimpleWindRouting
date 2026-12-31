// Erfundenes Wetter und feste Strecken, damit jeder Lauf dieselben Ergebnisse liefert
const tws = [0, 6, 10, 14, 20, 30], twa = [0, 35, 45, 60, 90, 120, 150, 180];
const v = [[0, 0, 0, 0, 0, 0], [0, 3, 4.6, 5.3, 5.6, 5], [0, 4.2, 6, 6.8, 7.1, 6.6], [0, 5, 7, 7.6, 7.9, 7.8], [0, 5.3, 7.4, 8.1, 8.7, 9], [0, 4.8, 7, 8, 8.9, 9.8], [0, 3.6, 5.6, 7.2, 8.3, 9.5], [0, 2.9, 4.7, 6.2, 7.6, 8.8]];
module.exports = {
  polar: {name: 'Test', tws, twa, v},
  // Wind (kn, Grad) an einem Ort nach h Stunden
  wind: (lat, lon, h, kn, dir) => [Math.max(0, kn + 4 * Math.sin(h / 9 + lat * 2)), (dir + 25 * Math.sin(h / 14 + lon) + 360) % 360],
  sea: {wind_wave_height: 1, wind_wave_period: 4.5, wind_wave_direction: 130, swell_wave_height: .5, swell_wave_period: 7, swell_wave_direction: 160, ocean_current_velocity: .4, ocean_current_direction: 200},
  // Kleines Trennungsgebiet und zwei Sperrzonen vor Split, Punkte delta-kodiert wie in zonen.json
  zones: {date: '2026-01-02', lanes: [[1610000, 4325000, 30000, 0], [1640000, 4335000, -30000, 0]], edges: [[1610000, 4320000, 30000, 0]], guess: [[1610000, 4342000, 30000, 0]],
    ways: [[[1610000, 4325000, 30000, 0], [1610000, 4330500, 30000, 0], [1610000, 4320000, 30000, 0]], [[1640000, 4335000, -30000, 0], [1640000, 4329500, -30000, 0], [1640000, 4342000, -30000, 0]]], areas: [[[1610000, 4329000, 30000, 0, 0, 2000, -30000, 0, 0, -2000]]],
    stop: [{p: [[1645000, 4315000, 15000, 0, 0, 15000, -15000, 0, 0, -15000]], n: '<b>Testzone</b>', k: 'Vogelschutz', t: '1. April bis 10. Juli', s: [401, 710]}, {p: [[1600000, 4310000, 5000, 0, 0, 5000, -5000, -5000]]}]},
  routes: {
    'Split–Vis': [[43.49, 16.43], [43.08, 16.21]],
    'Lavrio–Paros': [[37.69, 24.08], [37.10, 25.10]],
    'Kiel–Kopenhagen': [[54.4, 10.2], [55.6, 12.7]],
    'Çeşme–Istanbul': [[38.32, 26.2], [40.95, 28.95]]
  }
};
