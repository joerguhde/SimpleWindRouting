/* Tests für SimpleWindRouting. Einmal vorher in diesem Ordner: npm install
     node test/test.js            schnell: Text und Optik
     node test/test.js bedienung  dazu alle Knöpfe und Wegpunkte
     node test/test.js voll       dazu alle Strecken und Modelle, nach jeder Änderung an routing.js
     node test/test.js neu        Sollwerte in kern.json neu schreiben, nur wenn sich Routen ändern sollen
   Bilder liegen danach in test/bilder */
const path = require('path'), fs = require('fs'), LEVEL = {schnell: 1, bedienung: 2, voll: 3}, how = process.argv[2] || 'schnell', shots = path.join(__dirname, 'bilder');
(async () => {
  if (how !== 'neu' && !LEVEL[how]) throw new Error('Unbekannt: ' + how);
  fs.mkdirSync(shots, {recursive: true});
  const from = Date.now(), run = async (name, job) => { const t = Date.now(), bad = await job(); console.log((bad.length ? 'FEHLER ' : 'ok     ') + name + ' ' + ((Date.now() - t) / 1000).toFixed(1) + ' s' + bad.map(b => '\n   - ' + b).join('')); return bad.length; };
  let n = await run('Rechenkern', () => require('./kern')(how === 'neu' || how === 'voll', how === 'neu'));
  if (how !== 'neu') n += await run('Außengrenzen', () => { const r = require('child_process').spawnSync('python3', [path.join(__dirname, 'zonen_test.py')], {encoding: 'utf8'}); return r.status === 0 ? [] : [r.stderr || String(r.error)]; });
  if (how !== 'neu') n += await run('Oberfläche', () => require('./browser')(LEVEL[how], shots));
  console.log((n ? n + ' Fehler' : 'Alles in Ordnung') + ', ' + how + ', ' + ((Date.now() - from) / 1000).toFixed(0) + ' s');
  process.exit(n ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
