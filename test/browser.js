// Oberfläche im Browser. Alle Abfragen nach außen werden nachgestellt
const {chromium} = require('playwright'), fs = require('fs'), path = require('path'), D = require('./daten');
const ROOT = path.join(__dirname, '..');
const tile = c => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="${c}" d="M0 0h256v256H0z"/></svg>`;
const WAIT = 180000, TAP = 10000;                          // Rechnen darf dauern, ein Knopf muss gleich reagieren
const LEAF = path.dirname(require.resolve('leaflet/package.json')) + '/dist/leaflet.';

module.exports = async (level, shots) => {
  const bad = [], check = (ok, text) => { if (!ok) bad.push(text); }, browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({viewport: {width: 1180, height: 820}, timezoneId: 'Europe/Berlin', locale: 'de-DE'})).newPage(), $ = s => page.locator(s);
    let models = 1, zonesOk = false; page.setDefaultTimeout(TAP);
    page.on('pageerror', e => bad.push('Skriptfehler: ' + e.message));
    const t0 = Math.floor(Date.now() / 864e5) * 86400, time = Array.from({length: 168}, (_, i) => t0 + i * 3600);
    await page.route('**/*', r => {
      const u = new URL(r.request().url()), q = k => u.searchParams.get(k).split(',');
      if (u.host === 'app') { const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname); return fs.existsSync(f) ? r.fulfill({path: f}) : r.fulfill({status: 404}); }
      const lib = u.pathname.match(/leaflet\.min\.(js|css)$/); if (lib) return r.fulfill({path: LEAF + lib[1]});
      if (u.host === 'marine-api.open-meteo.com') {
        const hourly = {time}; for (const k in D.sea) hourly[k] = time.map(() => D.sea[k]);
        return r.fulfill({json: q('latitude').map(() => ({hourly}))});
      }
      if (u.host === 'api.open-meteo.com' && u.pathname === '/v1/forecast') {
        const lon = q('longitude'), ids = q('models');
        return r.fulfill({json: q('latitude').map((lat, i) => {
          const hourly = {time};
          ids.forEach((m, k) => {
            const x = time.map((_, t) => k < models ? D.wind(+lat, +lon[i], t, 15 + k, 130 + k * 8) : [null, null]);
            hourly['wind_speed_10m_' + m] = x.map(a => a[0]); hourly['wind_direction_10m_' + m] = x.map(a => a[1]); hourly['wind_gusts_10m_' + m] = x.map(a => a[0] && a[0] * 1.3);
          });
          return {hourly};
        })});
      }
      if (u.pathname.endsWith('/zonen/zonen.json')) return zonesOk ? r.fulfill({json: D.zones}) : r.fulfill({status: 503});
      if (/openstreetmap|openseamap/.test(u.host)) return r.fulfill({body: tile(/seamap/.test(u.host) ? 'none' : '#aad3df'), contentType: 'image/svg+xml'});
      return r.fulfill({status: 404, json: {}});
    });
    const ready = () => page.waitForFunction(() => document.querySelector('#results li') && !document.querySelector('#go').disabled, null, {timeout: WAIT});
    const text = s => $(s).innerText(), points = () => $('#list li').count(), shot = n => page.screenshot({path: path.join(shots, n + '.png')});
    const gpx = async pts => page.setInputFiles('#file', {name: 't.gpx', mimeType: '', buffer: Buffer.from('<gpx><rte><name>Test</name>' + pts.map(([a, o]) => `<rtept lat="${a}" lon="${o}"/>`).join('') + '</rte></gpx>')});
    const route = async (name, n) => { models = n; await gpx(D.routes[name]); await page.click('#go'); await page.click('#loadWind', {timeout: WAIT}); await ready(); check(await $('#results li').count() === n, name + ': nicht ' + n + ' Ergebnisse'); };

    /* Immer: eine kurze Route von der Datei bis zum Ergebnis */
    await page.goto('http://app/');
    check(await $('#warning').isVisible() && /keine Tiefen/.test(await $('#warning').innerText()), 'Keine Warnung beim ersten Start'); await page.waitForTimeout(400); await shot('warnung');
    await page.keyboard.press('Escape'); check(await $('#warning').isVisible(), 'Warnung lässt sich ohne Bestätigen schließen'); await page.click('#warnOk');
    const todo = () => page.evaluate(() => [...document.querySelectorAll('.todo')].filter(e => e.checkVisibility()).map(e => e.id).join()), seen = s => $(s).isVisible();
    check(await todo() === 'polarBtn,gpxBtn' && !await seen('#boatSet') && !await seen('#run'), 'Leerer Start: orange ist ' + await todo());
    check(await $('#tss').isChecked() && await $('#stop').isChecked() && await $('#bPerf').inputValue() === '90', 'Vorgaben: Haken oder Leistung falsch');
    const blank = () => page.evaluate(() => { const p = document.querySelector('.leaflet-blank-pane g path'); return !!p && /hatch/.test(getComputedStyle(p).fill) && !!document.querySelector('.nodata'); });
    check(await blank(), 'Gebiet ohne Daten nicht schraffiert');
    await shot('leer'); await page.setViewportSize({width: 390, height: 800}); await page.waitForTimeout(300); await shot('leer-handy'); await page.setViewportSize({width: 1180, height: 820});
    await page.uncheck('#tss'); await page.uncheck('#stop');
    await page.evaluate(p => localStorage.setItem('windrouting.polar', JSON.stringify(p)), D.polar);
    await page.reload(); check(!await $('#warning').isVisible(), 'Warnung kommt nach dem Bestätigen wieder');
    check(await todo() === 'bLwl,gpxBtn' && /Wasserlinienlänge, GPX/.test(await text('#missing')), 'Wasserlinie fehlt: orange ist ' + await todo());
    await page.fill('#bLwl', '11.69'); await page.press('#bLwl', 'Tab'); await shot('boot');
    await page.click('#boat .ready'); check(!await seen('#bLwl') && /11,69 m/.test(await text('#boatShort')), 'Boot klappt nicht zu');
    await route('Split–Vis', 1);
    check(!await blank(), 'Schraffur bleibt trotz Track'); check(await seen('#list'), 'Track nach dem Import nicht offen'); await $('#track').evaluate(e => e.scrollIntoView()); await shot('track');
    await page.click('#track .ready'); check(!await seen('#list') && /sm/.test(await text('#trackShort')), 'Track klappt nicht zu');
    check(/Ankunft/.test(await text('#results')), 'Ergebnis ohne Ankunft');
    check(await $('.leaflet-signs-pane .boat').count() === 1, 'Kein Boot auf der Karte');
    check(await $('#timebar').isVisible(), 'Kein Zeitregler');
    /* Export: Datei, und wo es geht das Teilen-Menü */
    const [load] = await Promise.all([page.waitForEvent('download'), page.click('#results .out')]), xml = fs.readFileSync(await load.path(), 'utf8');
    check(/^Test ICON-2I \d\d\.\d\d\. \d{4}\.gpx$/.test(load.suggestedFilename()), 'Export heißt ' + load.suggestedFilename());
    check(/<rte><name>Test ICON-2I/.test(xml) && (xml.match(/<rtept /g) || []).length > 1 && await page.evaluate(x => !new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror'), xml), 'Export ist keine lesbare Route');
    check(await page.evaluate(async () => { let got; navigator.canShare = () => true; navigator.share = async d => { got = d.files[0]; }; document.querySelector('#results .out').click(); await new Promise(r => setTimeout(r, 50)); delete navigator.canShare; delete navigator.share; return got?.name.endsWith('.gpx'); }), 'Teilen-Menü öffnet nicht');
    /* Verkehrstrennung und Sperrzonen: Fehler beim Laden, dann beide Haken */
    check(!await page.locator('.leaflet-zones-pane').count(), 'Zonen laden ohne Haken');
    await page.check('#tss'); await page.waitForFunction(() => /konnten nicht/.test(document.querySelector('#msg').innerText)); check(/konnten nicht geladen/.test(await text('#msg')), 'Zonen: keine Meldung bei Ladefehler');
    await page.click('#go'); await page.waitForFunction(() => /konnten nicht/.test(document.querySelector('#rmsg').innerText)); check(!await $('#results li').count(), 'Zonen fehlen, trotzdem gerechnet'); await page.uncheck('#tss');
    zonesOk = true; const ink = () => page.evaluate(() => { const c = document.querySelector('.leaflet-zones-pane canvas'); if (!c) return 'leer'; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let v = 0, r = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 20) d[i + 2] > d[i] ? v++ : r++; return (v > 200 ? 'violett' : '') + (r > 200 ? 'rot' : ''); });
    await page.check('#tss'); await page.waitForTimeout(300); check(await ink() === 'violett', 'Verkehrstrennung: zu sehen ist ' + await ink());
    check(!await seen('#msg'), 'Alte Fehlermeldung bleibt stehen'); await page.check('#stop'); await page.waitForTimeout(300); check(await ink() === 'violettrot', 'Beide Haken: zu sehen ist ' + await ink()); await shot('zonen');
    await page.click('#go'); await page.waitForFunction(() => document.querySelector('#results li') || document.querySelector('#loadWind').checkVisibility(), null, {timeout: WAIT});
    if (await seen('#loadWind')) await page.click('#loadWind');   // der Umweg kann einen größeren Ausschnitt brauchen
    await ready(); check(/Verkehrstrennung und Sperrzonen beachtet/.test(await text('#rmsg')) && /Quert Verkehrstrennung \(Beta\), Bug \d+°/.test(await text('#results')), 'Routing ohne Zonen: ' + await text('#rmsg')); await $('#results').evaluate(e => e.scrollIntoView()); await shot('zonen-route');
    await page.uncheck('#tss'); check(/Neu rechnen/.test(await text('#rmsg')), 'Haken geändert: kein Hinweis'); await page.waitForTimeout(300); check(await ink() === 'rot', 'Nur Sperrzonen: zu sehen ist ' + await ink());
    await page.click('#guideOpen'); check(await $('#guide').isVisible(), 'Hilfe öffnet nicht'); await shot('hilfe'); const v = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/routing\.js\?v=(\d+)/)[1], mail = decodeURIComponent(await $('#mail').getAttribute('href')); check(/^mailto:.+@.+\?subject=/.test(mail) && mail.includes('App-Version ' + v + '\r\n') && /\/tree\/[0-9a-f]{7,}$/.test(mail) && /JoergUhde73$/.test(await $('#coffee a').getAttribute('href')), 'Feedback oder Kaffee ohne Ziel'); await $('#coffee').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); check(await page.evaluate(() => document.querySelector('#coffee img').naturalWidth > 0), 'QR-Code fehlt'); await shot('kaffee');
    /* Hilfe: „Schließen“ bleibt an jeder Stelle erreichbar, unten steht die Version */
    const closable = () => page.evaluate(() => { const b = document.querySelector('#guideClose').getBoundingClientRect(); const g = document.querySelector('#guide').getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('#guideClose') && Math.abs(document.querySelector('.bar').getBoundingClientRect().top - g.top) < 1; });
    for (const [w, h] of [[390, 800], [1180, 820]]) { await page.setViewportSize({width: w, height: h}); for (const f of [0, .5, 1]) { await $('#guide').evaluate((e, f) => { e.scrollTop = e.scrollHeight * f; }, f); await page.waitForTimeout(100); check(await closable(), 'Hilfe lässt sich nicht schließen, Breite ' + w + ', Stelle ' + f); await shot('hilfe-' + w + '-' + f); } }
    check((await text('#about')).includes('Version ' + v) && /github\.com\/joerguhde\/SimpleWindRouting$/.test(await $('#about a').getAttribute('href')), 'Über die App: ' + await text('#about')); await page.click('#guideClose'); check(!await seen('#guide'), 'Hilfe schließt nicht');
    await shot('ipad');
    const wide = () => page.evaluate(() => document.querySelector('#map').clientWidth), narrow = await wide();
    await page.click('#hide'); await page.waitForTimeout(300); check(!await seen('aside') && !await seen('#hide') && await seen('#menu') && await wide() > narrow, 'Leiste klappt nicht ein'); await shot('eingeklappt');
    await page.click('#menu'); check(await seen('aside') && !await seen('#menu'), 'Leiste kommt nicht zurück');
    await page.setViewportSize({width: 798, height: 1020}); await page.waitForTimeout(300); await shot('hochformat');
    await page.setViewportSize({width: 390, height: 800}); await page.waitForTimeout(300); await shot('handy');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Am Handy breiter als der Bildschirm');
    await page.setViewportSize({width: 1180, height: 820});

    /* Kartenknöpfe: alles zeigen, Standort ohne und mit Freigabe */
    const view = () => page.evaluate(() => { const m = document.querySelector('#map').getBoundingClientRect(), t = document.querySelector('#timebar').getBoundingClientRect(); return [...document.querySelectorAll('path.wr, .leaflet-overlay-pane path[stroke="#111"]')].every(p => { const b = p.getBoundingClientRect(); return b.width && b.left >= m.left && b.right <= m.right && b.top >= m.top && b.bottom <= t.top; }); });
    for (const [w, h] of [[1180, 820], [390, 800]]) {
      await page.setViewportSize({width: w, height: h}); await page.waitForTimeout(300);
      for (let i = 0; i < 2; i++) { await page.click('.leaflet-control-zoom-in'); await page.waitForTimeout(400); }
      check(!await view(), 'Alles zeigen: Probe ist schon ganz im Bild'); await page.click('#all'); await page.waitForTimeout(500); check(await view(), 'Alles zeigen: Route nicht ganz im Bild bei Breite ' + w);
      const gap = await page.evaluate(() => document.querySelector('#timebar').getBoundingClientRect().top - document.querySelector('.tools').getBoundingClientRect().bottom); check(gap >= 0, 'Kartenknöpfe stoßen an das Windfeld: ' + gap); await shot('knoepfe-' + w);
    }
    /* Als Web-App: Abstand zum oberen Rand, eigener Hinweis */
    const solo = on => page.evaluate(on => { Object.defineProperty(navigator, 'standalone', {value: on, configurable: true}); document.documentElement.classList.toggle('solo', on); }, on);
    const tops = () => page.evaluate(() => ['.leaflet-control-zoom', '.leaflet-control-scale', '#guideOpen'].map(s => document.querySelector(s).getBoundingClientRect().top)), flat = await tops();
    await solo(true); await page.setViewportSize({width: 798, height: 1148}); await page.waitForTimeout(300);
    await page.click('#here'); await page.waitForFunction(() => !document.querySelector('#tip').hidden); check(/Standort und stelle app auf „Erlauben“/.test(await text('#tip')), 'Hinweis in der Web-App: ' + await text('#tip')); check((await tops()).slice(0, 2).every((y, i) => y === flat[i] + 14), 'Web-App: Kartenelemente zu weit oben'); await shot('web-app');
    await solo(false); await page.evaluate(() => { document.querySelector('#tip').hidden = true; }); await page.setViewportSize({width: 390, height: 800}); await page.waitForTimeout(300);
    await page.click('#here'); await page.waitForFunction(() => !document.querySelector('#tip').hidden); check(/nicht freigegeben/.test(await text('#tip')) && !await $('.here').count(), 'Standort ohne Freigabe: ' + await text('#tip')); await shot('standort-ohne');
    // wie in Safari: Die Seite selbst bekommt nach dem Nein keinen Standort mehr, nur ein neuer Rahmen
    await page.addInitScript(() => { if (window !== top) navigator.geolocation.getCurrentPosition = ok => ok({coords: {latitude: 43.3, longitude: 16.3}}); });
    await page.click('#here'); await page.waitForSelector('.here', {state: 'attached'}); await page.waitForTimeout(600); await shot('standort-handy');
    check(await page.evaluate(() => { const p = document.querySelector('.here').getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect(); return p.left > m.left + 40 && p.left < m.right - 40 && p.top > m.top + 20 && p.top < document.querySelector('#timebar').getBoundingClientRect().top; }) && !await seen('#tip'), 'Standort liegt nicht im Bild');
    await page.setViewportSize({width: 1180, height: 820}); await page.waitForTimeout(300); await page.click('#here'); await page.waitForTimeout(600); await shot('standort'); await page.click('#all');

    if (level > 1) {
      /* Reffs ändern nur die Anzeige */
      const big = () => $('#results li > span').first().innerText(), before = await big();
      await page.fill('#bReef1', '6'); await page.press('#bReef1', 'Tab'); await ready();
      check(/1\. Reff/.test(await text('#results')) && await big() === before, 'Reffwert ändern: Anzeige oder Fahrzeit falsch');
      /* Böen und zurück, Ansichten, Auge */
      await page.click('.mode label:has([value=gust])'); await ready(); check(/Gerechnet mit Böen/.test(await text('#rmsg')), 'Böen wirken nicht');
      await page.click('.mode label:has([value=mean])'); await ready(); check(await big() === before, 'Mittlerer Wind: Ergebnis nach dem Zurückschalten anders');
      for (const [k, t] of [['wave', 'Höhe'], ['current', 'Strömung'], ['wind', 'Wind']]) { await page.click(`.mode label:has([value=${k}])`); check((await text('#tModel')).startsWith(t), 'Ansicht ' + t + ' fehlt'); }
      const eye = $('#results button[aria-label^="Route"]').first();
      await eye.click(); check(await $('.leaflet-signs-pane .boat').count() === 0, 'Auge blendet nicht aus'); await eye.click();
      await page.click('#boat .head'); check(await seen('#bLwl'), 'Boot klappt nicht auf');
      for (const b of await $('.q[data-help]').all()) { await b.click(); check((await text('#helpX')).length > 20, 'Info-Knopf ohne Text'); await page.click('#helpClose'); }
      /* Wegpunkte löschen, verschieben, Rückgängig */
      await gpx([[43.49, 16.43], [43.3, 16.25], [43.08, 16.21]]); await page.waitForTimeout(500);
      await $('#list .del').nth(1).click(); check(await points() === 2, 'Löschen geht nicht'); await page.click('#undo'); check(await points() === 3, 'Rückgängig nach Löschen geht nicht');
      const pos = () => $('#list .pos').nth(1).innerText(), was = await pos(), b = await $('.leaflet-marker-pane .num').first().boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.move(x + 60, y + 20, {steps: 4}); await page.mouse.up();
      check(await pos() !== was, 'Verschieben geht nicht'); await page.click('#undo'); check(await pos() === was, 'Rückgängig nach Verschieben geht nicht');
      /* Der Export lässt sich wieder importieren */
      await page.setInputFiles('#file', {name: 'export.gpx', mimeType: '', buffer: Buffer.from(xml)}); await page.waitForTimeout(300);
      check(await points() === xml.match(/<rtept /g).length && /ICON-2I/.test(await text('#trackShort').catch(() => '') || await $('#name').innerText()), 'Export lässt sich nicht wieder importieren');
      await gpx([[43.49, 16.43], [43.3, 16.25], [43.08, 16.21]]); await page.waitForTimeout(300);
      /* Sperrzone antippen, Hilfe mit Stand */
      await page.click('#all'); await page.waitForTimeout(600);
      const at = await page.evaluate(() => { const c = document.querySelector('.leaflet-zones-pane canvas'), b = c.getBoundingClientRect(), g = c.getContext('2d'), k = c.width / b.width, m = document.querySelector('#map').getBoundingClientRect(); for (let y = m.top + 60; y < m.bottom - 60; y += 6) for (let x = m.left + 60; x < m.right - 60; x += 6) { const d = [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]].every(([u, v]) => g.getImageData((x + u - b.left) * k, (y + v - b.top) * k, 1, 1).data[3] > 20); if (d && document.elementFromPoint(x, y) === c) return [x, y]; } });
      check(at, 'Keine Sperrzone zum Antippen');
      if (at) { await page.mouse.click(...at); await page.waitForTimeout(400); const p = await text('.leaflet-popup-content'); check(/<b>Testzone<\/b>/.test(p) && /1\. April bis 10\. Juli/.test(p), 'Sperrzone antippen zeigt: ' + p); await page.keyboard.press('Escape'); }
      await page.click('[data-help=zones] >> nth=0'); check(/Stand: 02\.01\.2026/.test(await text('#helpX')) && /nicht amtlich/.test(await text('#helpX')), 'Hilfe zu Zonen ohne Stand'); await page.click('#helpClose');
      /* Route antippen zeigt ihren Wind, auch knapp daneben und aus einer anderen Ansicht. Ausgeblendete Routen zählen nicht */
      await route('Lavrio–Paros', 3); await page.waitForTimeout(600); const chosen = () => $('#results .pick[aria-pressed=true]').allInnerTexts();
      check((await $('#results .pick').allInnerTexts()).join() === 'ICON-EU,ECMWF,ARPEGE', 'Reihenfolge der Modelle falsch');
      // je Route der Punkt mit dem größten Abstand zu den anderen, dort dx Pixel daneben
      const spot = (k, dx) => page.evaluate(([c, dx]) => {
        const all = [...document.querySelectorAll('path.wr')].flatMap(p => { const t = p.getScreenCTM(), n = p.getTotalLength(), out = []; for (let d = 0; d <= n; d += 3) { const q = p.getPointAtLength(d).matrixTransform(t); out.push([p.getAttribute('stroke') === c, q.x, q.y]); } return out; }), rest = all.filter(q => !q[0]);
        const far = all.filter(q => q[0]).map(q => [Math.min(999, ...rest.map(o => Math.hypot(o[1] - q[1], o[2] - q[2]))), q]).sort((a, b) => b[0] - a[0])[0]; return {gap: far[0], at: [far[1][1] + dx, far[1][2]]};
      }, [['#0f0fee', '#0a6b0a', '#ff9a00'][k], dx]);
      for (const k of [2, 0, 1]) {
        const name = ['ICON-EU', 'ECMWF', 'ARPEGE'][k], {gap, at} = await spot(k, 0); await page.click('.mode label:has([value=wave])'); await page.mouse.click(...at); await page.waitForTimeout(300);
        check(gap > 2 && (await chosen()).join() === name && await text('#tModel') === 'Wind ' + name, 'Route ' + name + ' antippen zeigt ' + await text('#tModel') + ', Abstand ' + gap.toFixed(1)); await shot('tipp-' + name);
      }
      const gone = (await spot(0, 0)).at; for (const k of [0, 1]) await $('#results button[aria-label^="Route"]').nth(k).click();
      await page.mouse.click(...gone); await page.waitForTimeout(300); check((await chosen()).join() !== 'ICON-EU', 'Ausgeblendete Route lässt sich antippen');
      const side = (await spot(2, 14)).at; await page.click('.mode label:has([value=wave])'); await page.mouse.click(...side); await page.waitForTimeout(300); check((await chosen()).join() === 'ARPEGE', 'Tipp 14 Pixel neben der Route trifft nicht');
      for (const k of [0, 1]) await $('#results button[aria-label^="Route"]').nth(k).click();
      await gpx([[43.49, 16.43], [43.3, 16.25], [43.08, 16.21]]); await page.waitForTimeout(300);
      /* Neu laden behält die Route, Zurücksetzen löscht alles */
      await page.reload(); check(await points() === 3, 'Route nach Neuladen weg'); check(!await seen('#bLwl') && !await seen('#list') && await seen('#go'), 'Gespeichertes startet nicht zugeklappt'); check(await $('#stop').isChecked() && !await $('#tss').isChecked(), 'Haken nicht gemerkt');
      const reset = async () => { await page.click('#reset'); await page.waitForTimeout(400); };
      page.once('dialog', d => d.dismiss()); await reset(); check(await points() === 3, 'Abbrechen setzt trotzdem zurück');
      page.once('dialog', d => d.accept()); await reset(); check(await page.evaluate(() => localStorage.length) === 0 && await points() === 0 && await $('#warning').isVisible(), 'Zurücksetzen unvollständig'); await page.click('#warnOk'); check(await blank() && await $('#tss').isChecked(), 'Nach Zurücksetzen fehlen Schraffur oder Haken');
      if (level > 2) {
        /* Lange Strecke mit allen Modellen */
        await page.evaluate(p => localStorage.setItem('windrouting.polar', JSON.stringify(p)), D.polar);
        await page.reload(); await page.fill('#bLwl', '11.69'); await page.press('#bLwl', 'Tab');
        await route('Çeşme–Istanbul', 3); await shot('lang');
      }
    }
  } catch (e) { bad.push('Abbruch: ' + e.message.split('\n').slice(0, 3).join(' ')); }
  await browser.close(); return bad;
};
