'use strict';
/* ============================================================
   LA DEMO ET LA MESURE, EPROUVEES SANS ECRAN PUIS EN FENETRE.

   Ce que la demo n'a PAS le droit de faire compte autant que ce
   qu'elle montre : ecrire dans le journal des sets, apprendre des
   gouts, changer un reglage, rester par-dessus une vraie soiree.
   Et la mesure ne part ni avant d'avoir prevenu, ni pendant un set.
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
let ko = 0;
function verifier(quoi, ok, detail) {
  console.log('  ' + (ok ? 'ok   ' : 'RATE ') + quoi.padEnd(66) + (ok || detail == null ? '' : '  — ' + detail));
  if (!ok) ko++;
}
const RACINE = path.join(__dirname, '..');
const engine = require('../src/engine'), demomod = require('../src/demo'), mesure = require('../src/mesure');
const ecrire = require('../src/ecrire');

/* ---------- 1. la soiree inventee, avec le vrai moteur ---------- */
{
  const d = demomod.creer(engine);
  let bien = true, plans = true, detail = '';
  const vus = new Set();
  while (!d.finie()) {
    const n = d.now(0), s = d.suggestions(4);
    if (vus.has(n.id)) { bien = false; detail = 'deux fois ' + n.title; }
    vus.add(n.id);
    if (s.length < 3 || s.some(x => vus.has(x.id) || !(x.total > 0))) { bien = false; detail = n.title + ' : ' + s.length; }
    const p = s[0].plan;
    if (!p || !p.ok || Math.abs((p.start - n.ecoule) - demomod.AVANT) > 0.01) { plans = false; detail = n.title + ' ' + JSON.stringify(p); }
    d.charger(d.suivant());
  }
  verifier('la soiree va au bout, jamais deux fois le meme morceau', bien, detail);
  verifier('chaque morceau arrive ' + demomod.AVANT + ' s avant son point de lancement', plans, detail);
  verifier('elle s\'arrete d\'elle-meme', vus.size === demomod.MORCEAUX - 1, String(vus.size));
  verifier('le SOS repond aussi', demomod.creer(engine).secours().length > 0);
  verifier('un titre inconnu n\'est pas charge', demomod.creer(engine).charger(1) === null);
  const ids = demomod.bibliotheque().map(t => t.id);
  verifier('les identifiants ne croisent jamais une vraie bibliotheque', ids.every(i => i >= demomod.BASE) && new Set(ids).size === ids.length);
  /* choisir un titre plus bas dans la liste marche, et la serie suit */
  const e = demomod.creer(engine), t = e.suggestions(4)[2];
  const r = e.charger(t.id, true);
  verifier('le DJ peut choisir lui-meme', r && r.rang === 2 && r.serie === 1 && e.gestes() === 1, JSON.stringify(r));
}

/* ---------- 2. la mesure ---------- */
(async () => {
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'liaison-mesure-'));
  const envois = [];
  const o = (x) => Object.assign({ ecrire, dossier: D, accord: 'oui', enSet: false, version: '1.7.0', plateforme: 'darwin',
    langue: 'it', envoyer: async c => { envois.push(c); return { code: 200 }; } }, x || {});
  verifier('sans reponse a l\'accueil, rien n\'est note', !mesure.noter(ecrire, D, undefined, 'premier') && !mesure.noter(ecrire, D, 'non', 'premier'));
  verifier('une etape inconnue est refusee', !mesure.noter(ecrire, D, 'oui', 'titre-du-morceau'));
  verifier('une etape se note une fois', mesure.noter(ecrire, D, 'oui', 'premier') && !mesure.noter(ecrire, D, 'oui', 'premier'));
  verifier('JAMAIS pendant un set', await mesure.partir(o({ enSet: true })) === 0 && envois.length === 0);
  verifier('jamais sans accord', await mesure.partir(o({ accord: undefined })) === 0 && await mesure.partir(o({ accord: 'non' })) === 0 && envois.length === 0);
  verifier('serveur injoignable : ca repartira', await mesure.partir(o({ envoyer: async () => ({ code: 0 }) })) === 0 && mesure.lire(ecrire, D).attente.length === 1);
  verifier('puis ca part', await mesure.partir(o()) === 1 && envois.length === 1);
  verifier('l\'enveloppe ne porte que quatre champs', Object.keys(envois[0]).sort().join() === 'etapes,l,os,v' &&
    JSON.stringify(envois[0]) === '{"etapes":["premier"],"v":"1.7.0","os":"mac","l":"it"}', JSON.stringify(envois[0]));
  verifier('et ne repart jamais', !mesure.noter(ecrire, D, 'oui', 'premier') && await mesure.partir(o()) === 0);
  verifier('le retour attend sept jours', !mesure.retourDu(ecrire, D) && mesure.retourDu(ecrire, D, Date.now() + 8 * 86400000));
  mesure.noter(ecrire, D, 'oui', 'biblio'); mesure.oublier(ecrire, D);
  verifier('refuser efface ce qui attendait', mesure.lire(ecrire, D).attente.length === 0);
  fs.writeFileSync(path.join(D, 'mesure.json'), '[null'); 
  /* ecrire.js reprend alors sa copie precedente : on veut une forme
     saine, pas forcement vide. */
  let sain = false; try { const x = mesure.lire(ecrire, D); sain = Array.isArray(x.attente) && !!x.faites; } catch (e) {}
  verifier('un fichier abime ne fait rien tomber', sain);
  fs.rmSync(D, { recursive: true, force: true });

  await integration();
  await fenetres();
  console.log('\n' + (ko ? ko + ' RATE(S)' : 'demo et mesure : on montre tout, on ne retient personne.'));
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

/* ---------- 3. main.js pour de vrai, avec un faux Electron ---------- */
async function integration() {
  const BAC = fs.mkdtempSync(path.join(os.tmpdir(), 'liaison-demo-'));
  fs.mkdirSync(path.join(BAC, 'node_modules', 'electron'), { recursive: true });
  fs.cpSync(path.join(RACINE, 'src'), path.join(BAC, 'src'), { recursive: true });
  fs.copyFileSync(path.join(RACINE, 'package.json'), path.join(BAC, 'package.json'));
  fs.copyFileSync(path.join(__dirname, 'faux-electron.js'), path.join(BAC, 'node_modules', 'electron', 'index.js'));
  fs.writeFileSync(path.join(BAC, 'node_modules', 'electron', 'package.json'), '{"name":"electron","main":"index.js"}');
  for (const m of ['ffmpeg-static', 'ffprobe-static', 'qrcode']) {
    const src = path.join(RACINE, 'node_modules', m);
    if (fs.existsSync(src)) { try { fs.symlinkSync(src, path.join(BAC, 'node_modules', m), 'dir'); } catch (e) {} }
  }
  const el = require(path.join(BAC, 'node_modules', 'electron'));
  const DON = path.join(BAC, 'donnees');
  fs.mkdirSync(DON, { recursive: true });
  el.app.getPath = n => n === 'home' ? BAC : DON;
  require(path.join(BAC, 'src', 'main.js'));
  const h = c => el.__handlers[c];
  const liste = () => fs.readdirSync(DON).sort().join();
  const avant = liste();
  const r = await h('demo:demarrer')({});
  verifier('app : la demo demarre sans bibliotheque', r && r.ok, JSON.stringify(r));
  const c = await h('config:get')({});
  const n = await h('now:get')({}), s = await h('suggest')({});
  verifier('app : config, morceau et liste viennent de la demo', c.demo && n.how === 'demo' && s.length === 4 && s[0].plan.ok);
  verifier('app : le compte a rebours est vivant', n.ecoule > 0 && Math.abs(s[0].plan.start - n.ecoule - demomod.AVANT) < 1);
  await h('config:set')({}, { arc: 'down' });
  const l = await h('track:load')({}, s[1].id);
  const n2 = await h('now:get')({});
  verifier('app : lancer un titre de la liste', l.ok && l.demo && n2.id === s[1].id);
  verifier('app : un titre glisse n\'est pas propose au systeme', (await h('drag:possible')({}, s[0].id)) === false);
  await h('demo:arreter')({});
  const c2 = await h('config:get')({});
  verifier('app : apres l\'arret, plus rien d\'invente', !c2.demo && await h('now:get')({}) === null && (await h('suggest')({})).length === 0);
  verifier('app : la pente essayee n\'est pas enregistree', c2.config.arc !== 'down', c2.config.arc);
  verifier('app : la demo n\'ecrit rien sur le disque', liste() === avant, avant + ' → ' + liste());
  await h('mesure:choisir')({}, false);
  verifier('app : la case coupee est retenue', (await h('config:get')({})).config.mesure === 'non');
  fs.rmSync(BAC, { recursive: true, force: true });
}

/* ---------- 4. les vraies fenetres, dans les quatre langues ---------- */
async function fenetres() {
  let chromium = null;
  try { chromium = require('playwright').chromium; } catch (e) { try { chromium = require('playwright-core').chromium; } catch (e2) {} }
  if (!chromium) return console.log('  (playwright absent — fenetres non verifiees)');
  let b;
  for (const essai of [undefined, process.env.CHROMIUM, '/opt/pw-browsers/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']) {
    if (essai !== undefined && !essai) continue;
    try { b = await chromium.launch(essai ? { executablePath: essai } : undefined); break; } catch (e) {}
  }
  if (!b) return console.log('  (navigateur absent — fenetres non verifiees)');
  const src = fs.readFileSync(path.join(__dirname, 'test-widget.js'), 'utf8');
  const d0 = src.indexOf('await p.addInitScript('), d1 = src.indexOf('}, { styles: STYLES });', d0);
  const init = eval('(' + src.slice(d0 + 'await p.addInitScript('.length, d1 + 1) + ')');
  const FR = /\b(morceaux|inventés|moteur|Arrêter|Revoir|Lancer|Voir la démo|logiciel de mix|identifiant|soirée|Démo)\b/;
  for (const L of ['fr', 'en', 'it', 'es', 'de', 'pt', 'nl']) {
    const q = L === 'fr' ? '' : '?lang=' + L;
    const p = await b.newPage({ viewport: { width: 344, height: 760 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(init, { styles: [] });
    await p.goto('file://' + path.join(RACINE, 'src', 'ui', 'widget.html') + q);
    await p.waitForTimeout(400);
    const d = demomod.creer(engine);
    await p.evaluate(x => { window.__ecoute.demo({ actif: true }); window.__ecoute.now(x.n); window.__ecoute.suggestions(x.s); window.__ecoute.pris({ pris: true, rang: 0, serie: 2, ceSoir: 2 }); }, { n: d.now(0), s: d.suggestions(4) });
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => ({
      bar: document.querySelector('#demoBar').offsetHeight, bouton: document.querySelector('#demoBtn').textContent,
      dit: document.querySelector('#demoTxt').textContent, rebours: document.querySelector('#refD').textContent,
      rail: document.querySelector('#rail').offsetHeight, go: document.querySelector('#list .go').textContent,
      rangs: document.querySelectorAll('#list .row').length, glisse: document.querySelectorAll('#list [draggable]').length,
      large: document.documentElement.scrollWidth, titre: document.querySelector('#refT').textContent }));
    verifier(L + ' : la demo dit qu\'elle en est une', r.bar > 0 && r.dit.length > 10 && !errs.length, errs[0] || r.dit);
    verifier(L + ' : quatre titres, un compte a rebours, rien a glisser', r.rangs === 4 && /0:1\d/.test(r.rebours) && !r.glisse && r.large <= 344, JSON.stringify(r));
    verifier(L + ' : les filtres de la vraie bibliotheque se retirent', r.rail === 0);
    if (L !== 'fr') verifier(L + ' : rien en francais dans la demo', !FR.test([r.bouton, r.dit, r.go].join(' ')), [r.bouton, r.dit, r.go].join(' | '));
    if (process.env.CAPTURES) await p.screenshot({ path: process.env.CAPTURES + '/demo-' + L + '.png' });
    /* 1.10.0 : mettre de cote */
    const c = await p.evaluate(async x => {
      renderCote([{ id: 3, title: 'Brasier 7', key: '9B', cale: true, total: 78 }, { id: 4, title: 'Fin Lent', key: '5A', cale: false, total: 0, via: { id: 9, title: 'Un titre assez long pour devoir se couper (Extended Mix)', artist: 'Quelqu\'un', key: '6A' } }]);
      await new Promise(r => setTimeout(r, 120));
      const b = document.querySelector('#cote'), o = { vus: b.querySelectorAll('.ct').length, cale: b.querySelectorAll('.ct.cale').length, large: document.documentElement.scrollWidth,
        signets: document.querySelectorAll('#list .mc').length, rangs: document.querySelectorAll('#list .row.tempo').length, txt: b.querySelector(':scope>span').textContent,
        via: document.querySelector('#via').textContent, viaVu: document.querySelector('#via').offsetHeight, viaMot: document.querySelector('#via span').textContent, viaDrag: document.querySelector('#via').dataset.id };
      return o;
    });
    verifier(L + ' : la liste de cote s\'affiche, et montre ce qui se cale', c.vus === 2 && c.cale === 1 && c.large <= 420 && c.signets === c.rangs, JSON.stringify(c));
    verifier(L + ' : et dit par quoi passer pour arriver au titre', c.viaVu > 10 && c.viaVu < 40 && c.viaDrag === '9' && /Fin Lent/.test(c.via), JSON.stringify(c));
    if (L !== 'fr') verifier(L + ' : et elle est traduite', c.txt !== 'De côté' && c.viaMot !== 'Passe d\'abord', c.txt + ' | ' + c.viaMot);
    if (process.env.CAPTURES) await p.screenshot({ path: process.env.CAPTURES + '/cote-' + L + '.png' });
    await p.evaluate(() => renderCote([]));
    /* 1.8.0 : la hauteur « de loin », avec le titre le plus long du monde */
    if (process.env.CAPTURES && L === 'fr') await p.exposeFunction('__pause', () => p.screenshot({ path: process.env.CAPTURES + '/loin-long.png' }).then(() => 1));
    const g = await p.evaluate(async x => {
      const px = (q, e) => parseFloat(getComputedStyle(typeof q === 'string' ? document.querySelector(q) : q).fontSize);
      poserDensite('loin', false);
      const mesure = () => ({ rebours: document.querySelector('#refD').offsetHeight ? px('#refD i') : 0, titre: px('#list .best .n'), chiffres: [...document.querySelectorAll('#list .best .gros b')].map(b => Math.round(px(b)) + ':' + b.firstChild.textContent),
        rangs: [...document.querySelectorAll('#list .row')].filter(r => r.offsetHeight).length, large: document.documentElement.scrollWidth, qui: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > 344.5 && e.offsetHeight).map(e => e.tagName + '.' + e.className + '#' + e.id).slice(0, 4),
        coupe: [...document.querySelectorAll('#list .row .n')].filter(n => n.offsetHeight && n.scrollHeight > n.clientHeight + 6).length,
        rail: document.querySelector('#rail').offsetHeight, copier: document.querySelector('#list .go').offsetHeight, plan: document.querySelector('.best .plan').offsetHeight,
        sos: document.querySelector('#btnSos').offsetHeight, bas: document.querySelector('.foot').getBoundingClientRect().bottom });
      const avec = mesure();
      const long = x.s.map((y, i) => i ? y : Object.assign({}, y, { title: 'Une nuit entière à attendre le dernier métro (Extended Club Remix)' }));
      renderSug(long); await new Promise(r => setTimeout(r, 700)); const longs = mesure();
      longs.h = [...document.querySelectorAll('#list .row .n')].map(n => [n.scrollHeight, n.clientHeight]);
      if (window.__pause) await window.__pause();
      renderSug(x.s); renderNow(Object.assign({}, x.n, { id: 5, ecoule: null })); poserInstants(false); renderNow(Object.assign({}, x.n, { id: 6 })); const sans = mesure();
      const cab = () => ['#refD', '.best .plan', '.strip .mk'].map(q => { const e = document.querySelector(q); return e ? e.getClientRects().length : -1; });
      poserDensite('cabine', false); const muet = cab(); poserInstants(true); const parle = cab(); poserDensite('loin', false);
      renderNow(x.n);
      await new Promise(r => setTimeout(r, 150));
      return { avec, longs, sans, muet, parle, nom: document.querySelector('#btnDens').title };
    }, { n: d.now(0), s: d.suggestions(4) });
    verifier(L + ' : de loin, le titre domine et le compte a rebours reste petit', g.avec.rebours > 0 && g.avec.rebours <= 16 && g.avec.titre >= 60 && g.avec.chiffres.length === 3 && g.avec.rangs === 2 && !g.avec.rail && g.avec.copier > 0 && g.avec.sos > 0, JSON.stringify(g.avec));
    verifier(L + ' : rien ne deborde, meme un titre interminable', g.avec.large <= 344 && g.longs.large <= 344 && !g.longs.coupe && g.longs.bas <= 760, JSON.stringify(g.longs));
    verifier(L + ' : le reglage retire les instants partout, et les rend', g.sans.rebours === 0 && g.avec.plan === 0 && g.muet.every(x => x === 0) && g.parle.every(x => x > 0), JSON.stringify([g.muet, g.parle]));
    if (L !== 'fr') verifier(L + ' : son nom est traduit', !/De loin|Barre|cliquer/.test(g.nom), g.nom);
    if (process.env.CAPTURES) { await p.waitForTimeout(500); await p.screenshot({ path: process.env.CAPTURES + '/loin-' + L + '.png' });
      if (L === 'fr') { await p.evaluate(() => appliquerTheme('jour')); await p.waitForTimeout(200); await p.screenshot({ path: process.env.CAPTURES + '/loin-jour.png' }); await p.evaluate(() => { debutLocal -= 13500; battre(); appliquerTheme('nuit'); }); await p.waitForTimeout(200); await p.screenshot({ path: process.env.CAPTURES + '/loin-top.png' }); } }
    await p.evaluate(() => poserDensite('cabine', false));
    await p.evaluate(() => { window.__ecoute.demo({ actif: false, raison: 'fin' }); window.__ecoute.now(null); window.__ecoute.suggestions([]); });
    await p.waitForTimeout(300);
    const f = await p.evaluate(() => ({ on: document.querySelector('#demoBar').classList.contains('on'), b: document.querySelector('#demoBtn').textContent,
      t: document.querySelector('#demoTxt').textContent, serie: document.querySelector('#serie').offsetHeight, rail: document.querySelector('#rail').offsetHeight, bis: (document.querySelector('[data-demo]') || {}).textContent }));
    verifier(L + ' : a la fin, la suite est dite et les filtres reviennent', f.on && !f.serie && f.rail > 0 && !!f.bis && (L === 'fr' || !FR.test(f.b + f.t + f.bis)), JSON.stringify(f));
    if (process.env.CAPTURES) await p.screenshot({ path: process.env.CAPTURES + '/demo-fin-' + L + '.png' });
    await p.close();

    const a = await b.newPage({ viewport: { width: 560, height: 900 } });
    a.on('pageerror', e => errs.push('accueil : ' + e.message));
    await a.addInitScript(() => {
      window.__choix = []; window.__ec = {};
      window.liaison = { on: (c, f) => { window.__ec[c] = f; }, iconDataUrl: async () => '', setHeight: h => { window.__h = h; },
        licenseStatus: async () => ({ tier: 'trial', label: 'Essai', trialLeft: 7, key: null }), getConfig: async () => ({ config: {}, demo: true }),
        mesureChoisir: async o => { window.__choix.push(o); }, closeLicence: () => {}, tarifs: async () => null, bilan: async () => null, openExternal: () => {} };
    });
    await a.goto('file://' + path.join(RACINE, 'src', 'ui', 'licence.html') + (q ? q + '&v=welcome' : '?v=welcome'));
    await a.waitForTimeout(500);
    await a.evaluate(() => window.__ec.demo({ actif: true }));
    await a.waitForTimeout(300);
    const w = await a.evaluate(() => ({ coche: document.querySelector('#optCompte').checked, txt: document.querySelector('#compte').innerText,
      note: document.querySelector('#demoNote').offsetHeight, h: window.__h, bas: document.querySelector('#v-welcome').getBoundingClientRect().bottom }));
    verifier(L + ' : l\'accueil previent, et la case est visible', w.coche && w.txt.length > 60 && w.note > 0 && w.h >= Math.min(900, w.bas), JSON.stringify(w));
    if (L !== 'fr') verifier(L + ' : l\'accueil parle la langue', !FR.test(w.txt), w.txt);
    await a.click('#optCompte');
    verifier(L + ' : decocher est transmis', JSON.stringify(await a.evaluate(() => window.__choix)) === '[false]' && !errs.length, errs[0]);
    if (process.env.CAPTURES) await a.screenshot({ path: process.env.CAPTURES + '/accueil-' + L + '.png', fullPage: true });
    await a.close();
  }
  await b.close();
}
