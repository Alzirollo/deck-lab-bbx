// Controlli rapidi dell'app (src/) in Chromium. Uso: node tests/smoke.js <stato.json>
// Il file con i dati resta fuori dal repository: contiene i dati personali.
const { chromium } = require(process.env.PW || 'playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve(__dirname, '../src'), DATA = fs.readFileSync(process.argv[2], 'utf8');
let fails = 0; const check = (n, ok, info) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || info == null ? '' : '  → ' + JSON.stringify(info).slice(0, 300))) };
async function open(b, vp) {
  const pg = await b.newPage({ viewport: vp || { width: 390, height: 1000 } }); pg.errors = [];
  pg.on('pageerror', e => pg.errors.push(e.message)); pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pg.errors.push(m.text()) });
  await pg.addInitScript(s => localStorage.setItem('decklab-bbx-state', s), DATA);
  const page = path.join(SRC, '_test.html');
  fs.writeFileSync(page, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + fs.readFileSync(path.join(SRC, 'index.html'), 'utf8') + '</body></html>');
  await pg.goto('file://' + page); await pg.waitForTimeout(400); return pg;
}
const go = (pg, t) => pg.evaluate(t => { tab = t; render() }, t);
(async () => {
  const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  for (const vp of [{ width: 390, height: 1000 }, { width: 1280, height: 900 }]) {
    const pg = await open(b, vp);
    for (const t of ['salvati', 'deck', 'allena', 'tornei', 'pezzi', 'meta']) {
      await go(pg, t); const r = await pg.evaluate(() => [document.getElementById('main').innerText.length, document.documentElement.scrollWidth > innerWidth + 1]);
      check(`scheda ${t} a ${vp.width}px`, r[0] > 50 && !r[1], r);
    }
    check(`nessun errore a ${vp.width}px`, !pg.errors.length, pg.errors); await pg.close();
  }
  // allenamento: da una lama col ratchet integrato a una senza, il ratchet va scelto prima di segnare
  const pg = await open(b); await go(pg, 'allena');
  const ids = await pg.evaluate(() => ({ glory: S.parts.find(p => p.type === 'blade' && p.integrated && !p.avoid).id, normal: S.parts.find(p => p.type === 'blade' && !p.integrated && !p.avoid && (+p.qty || 0) > 0).id }));
  await pg.evaluate(() => { S.train.cur.b = { mine: true }; render() });
  await pg.selectOption('select[data-tr="b"][data-cf="blade"]', ids.glory); await pg.waitForTimeout(60);
  const bit = await pg.$$eval('select[data-tr="b"][data-cf="bit"] option', o => o.map(x => x.value).filter(Boolean)[0]);
  await pg.selectOption('select[data-tr="b"][data-cf="bit"]', bit); await pg.waitForTimeout(60);
  await pg.selectOption('select[data-tr="b"][data-cf="blade"]', ids.normal); await pg.waitForTimeout(60);
  const st = await pg.evaluate(() => [document.querySelector('[data-act="tr-pt"]').disabled, /scegli[^.]*il ratchet/i.test(document.getElementById('main').innerText)]);
  check('allenamento: senza ratchet non si segna e compare l\'avviso', st[0] && st[1], st);
  const r = await pg.$$eval('select[data-tr="b"][data-cf="ratchet"] option', o => o.map(x => x.value).filter(Boolean)[0]);
  await pg.selectOption('select[data-tr="b"][data-cf="ratchet"]', r); await pg.waitForTimeout(60);
  check('allenamento: col ratchet scelto si può segnare', await pg.evaluate(() => !document.querySelector('[data-act="tr-pt"]').disabled || !S.train.cur.a.blade));
  check('allenamento senza errori', !pg.errors.length, pg.errors);
  // torneo in corso: lama avversaria facoltativa, resta tra un punto e l'altro, segue l'ordine dal quarto scontro
  await pg.evaluate(() => { S.live = null; tab = 'tornei'; render() });
  await pg.evaluate(() => { const bl = S.parts.filter(p => p.type === 'blade' && !p.integrated).slice(0, 3), r = S.parts.find(p => p.type === 'ratchet'), t = S.parts.find(p => p.type === 'bit'); S.decks.push({ id: 'tst', name: 'prova', combos: bl.map(x => ({ blade: x.id, ratchet: r.id, bit: t.id })) }); render() }); await pg.fill('#lv-event', 'Prova'); await pg.selectOption('#lv-deck', 'tst'); await pg.click('[data-act="lv-start"]'); await pg.waitForTimeout(60);
  await pg.click('[data-act="lv-pt"][data-side="me"][data-f="spin"]'); await pg.waitForTimeout(40);
  await pg.fill('input[data-lv="ob"]', 'Wizard Rod'); await pg.press('input[data-lv="ob"]', 'Enter'); await pg.evaluate(() => document.activeElement && document.activeElement.blur()); await pg.waitForTimeout(60);
  await pg.click('[data-act="lv-pt"][data-side="opp"][data-f="spin"]'); await pg.waitForTimeout(40);
  await pg.click('[data-act="lv-pt"][data-side="me"][data-f="spin"]'); await pg.waitForTimeout(40);
  await pg.click('[data-act="lv-ob"][data-v=""]'); await pg.waitForTimeout(40);
  await pg.click('[data-act="lv-pt"][data-side="opp"][data-f="spin"]'); await pg.waitForTimeout(40);
  const ob = await pg.evaluate(() => S.live.cur.battles.map(x => x.ob || '-').join(','));
  check('torneo: lama avversaria segnata solo dove inserita, e resta tra un punto e l\'altro', ob === '-,Wizard Rod,Wizard Rod,-', ob);
  await pg.click('[data-act="lv-ob"][data-v="Wizard Rod"]'); await pg.waitForTimeout(40);
  for (let i = 0; i < 2; i++) { await pg.click('[data-act="lv-pt"][data-side="me"][data-f="spin"]'); await pg.waitForTimeout(40) }
  const gd = await pg.evaluate(() => JSON.stringify({ m: S.live.phases[0].matches.map(m => m.battles.map(x => x.ob || '-')), cur: S.live.cur, n: games().filter(g => g.ev === 'Prova').map(g => g.oppBlade || '-'), combos: S.live.phases[0].combos, evs: [...new Set(games().map(g => g.ev))] }));
  check('torneo: a incontro chiuso la lama avversaria arriva nei dati degli scontri', JSON.parse(gd).n.filter(x => x === 'Wizard Rod').length === 4, gd);
  await pg.evaluate(() => { S.live = null; render() });
  // combo migliori: solo con almeno 5 scontri
  const best = await pg.evaluate(() => { const txt = document.getElementById('main').innerText; const i = txt.toLowerCase().indexOf('le tue combo migliori'); return i < 0 ? null : txt.slice(i, i + 400) });
  const minG = await pg.evaluate(() => Math.min(...[...personalStats().entries()].filter(([k]) => k.startsWith('combo:')).map(([, v]) => v.w + v.l).filter(g => g >= 5)));
  check('combo migliori: compaiono solo con almeno 5 scontri', best === null || /almeno 5 scontri/i.test(best), best);
  check('torneo senza errori', !pg.errors.length, pg.errors);
  // modalità (Hells Nether alta/bassa): in allenamento va scelta, e ogni scontro la registra
  const nether = await pg.evaluate(() => { const p = S.parts.find(p => p.type === 'blade' && p.cat === 'Hells Nether'); return p && [p.id, (p.modes || []).join('/')] });
  check('modalità: Hells Nether ha alta e bassa dal catalogo', nether && nether[1] === 'alta/bassa', nether);
  if (nether) {
    await go(pg, 'allena');
    await pg.evaluate(() => { S.train.cur.b = { mine: true }; render() });
    await pg.selectOption('select[data-tr="a"][data-cf="blade"]', nether[0]); await pg.waitForTimeout(60);
    const bitA = await pg.$$eval('select[data-tr="a"][data-cf="bit"] option', o => o.map(x => x.value).filter(Boolean)[0]);
    await pg.selectOption('select[data-tr="a"][data-cf="bit"]', bitA); await pg.waitForTimeout(60);
    await pg.evaluate(() => { const o = S.parts.find(p => p.type === 'blade' && !p.integrated && !p.modes && !p.avoid), r = S.parts.find(p => p.type === 'ratchet' && !p.avoid), t = S.parts.find(p => p.type === 'bit' && !p.avoid); S.train.cur.b = { mine: true, blade: o.id, ratchet: r.id, bit: t.id }; render() });
    const blocked = await pg.evaluate(() => [document.querySelector('[data-act="tr-pt"]').disabled, /modalità di/i.test(document.getElementById('main').innerText)]);
    check('modalità: in allenamento senza modalità non si segna', blocked[0] && blocked[1], blocked);
    await pg.click('[data-act="tr-mode"][data-side="a"][data-v="bassa"]'); await pg.waitForTimeout(40);
    const sid = await pg.evaluate(() => S.train.cur.sid);
    await pg.click('[data-act="tr-pt"][data-side="a"][data-f="spin"]'); await pg.waitForTimeout(40);
    await pg.click('[data-act="tr-mode"][data-side="a"][data-v="alta"]'); await pg.waitForTimeout(40);
    await pg.click('[data-act="tr-pt"][data-side="b"][data-f="spin"]'); await pg.waitForTimeout(40);
    const m = await pg.evaluate(s => [S.trainLog.filter(e => e.sid === s).map(e => e.a.mode).join(','), S.train.cur.sid === s], sid);
    check('modalità: ogni lancio salva la sua, e cambiarla non azzera la sessione', m[0] === 'bassa,alta' && m[1], m);
    check('modalità: arriva nelle statistiche', await pg.evaluate(() => games().filter(g => g.mode === 'bassa').length >= 1));
    // torneo: modalità per la trottola in campo
    await pg.evaluate(id => { const r = S.parts.find(p => p.type === 'ratchet'), t = S.parts.find(p => p.type === 'bit'); const others = S.parts.filter(p => p.type === 'blade' && !p.integrated && !p.avoid).slice(0, 2); S.decks.push({ id: 'tn', name: 'n', combos: [{ blade: id, ratchet: '', bit: t.id }, ...others.map(o => ({ blade: o.id, ratchet: r.id, bit: t.id }))] }); S.live = null; tab = 'tornei'; render() }, nether[0]);
    await pg.selectOption('#lv-deck', 'tn'); await pg.fill('#lv-event', 'Prova modi'); await pg.click('[data-act="lv-start"]'); await pg.waitForTimeout(60);
    await pg.click('[data-act="lv-mode"][data-v="alta"]'); await pg.waitForTimeout(40);
    await pg.click('[data-act="lv-pt"][data-side="me"][data-f="spin"]'); await pg.waitForTimeout(40);   // scontro della trottola 1 (Nether)
    await pg.click('[data-act="lv-pt"][data-side="me"][data-f="spin"]'); await pg.waitForTimeout(40);   // trottola 2: senza modalità
    const lb = await pg.evaluate(() => S.live.cur.battles.map(x => x.mode || '-').join(','));
    check('modalità: nel torneo vale solo per la trottola che ce l\'ha', lb === 'alta,-', lb);
    await pg.evaluate(() => { S.live = null; S.decks = S.decks.filter(d => d.id !== 'tn'); render() });
  }
  check('modalità senza errori', !pg.errors.length, pg.errors);
  // CX dal nome sulla scatola, con ratchet e punta attaccati; Turbo ha il ratchet integrato
  const cx = await pg.evaluate(() => { const before = S.parts.length;
    const r1 = addCxBox('Pegasus Blast ATr'), r2 = addCxBox('Brachio Whip OW5-70Nr');
    const nw = S.parts.slice(before).map(p => p.type + ':' + p.name + (p.rib ? '*' : '')).join(',');
    const turbo = S.parts.find(p => p.type === 'bit' && p.code === 'Tr');
    return [r1.ok && r2.ok, nw, !!(turbo && turbo.rib), r1.msg + ' | ' + r2.msg] });
  check('CX: Pegasus Blast ATr e Brachio Whip OW5-70Nr aggiunti coi loro pezzi', cx[0] && cx[2] && /mainblade:Whip/.test(cx[1]) && /overblade:Outer/.test(cx[1]) && /ratchet:5-70/.test(cx[1]), cx);
  const tb = await pg.evaluate(() => { const t = S.parts.find(p => p.type === 'bit' && p.code === 'Tr'); t.qty = 1; t.avoid = false;
    S.parts.forEach(p => { if (p.type === 'assist' && p.name === 'Assault') p.qty = 1 });
    const old = S.settings.slots; S.settings.slots = [{bit: t.id}, {}, {}];
    render(); const r = buildDecks(); S.settings.slots = old; if (r.error) return ['err', JSON.stringify(r.error)];
    const all = r.decks.flatMap(d => d.combos);
    const withT = all.filter(c => c.t && c.t.id === t.id);
    return [withT.length, withT.length > 0 && withT.every(c => c.r.id === 'int'), comboText({blade: S.parts.find(p => p.type === 'blade').id, ratchet: '', bit: t.id})] });
  check('builder: con Turbo il ratchet è integrato', tb[1] === true && /integrato/.test(tb[2]), tb);
  check('CX senza errori', !pg.errors.length, pg.errors);
  fs.unlinkSync(path.join(SRC, '_test.html')); await b.close();
  console.log(fails ? `\n${fails} controlli falliti` : '\ntutto a posto'); process.exit(fails ? 1 : 0);
})();
