'use strict';
/* ============================================================
   LIAISON EN ANGLAIS.

   Le traducteur (src/ui/i18n.js) et son dictionnaire (i18n-en.js).
   On verifie la mecanique — phrases fixes, phrases fabriquees,
   nombres, ce qui ne doit JAMAIS etre traduit — puis on ouvre le
   vrai widget en anglais et on cherche du francais qui depasse.
   ============================================================ */
const path = require('path');
const fs = require('fs');
const I = require('../src/ui/i18n.js');
const EN = require('../src/ui/i18n-en.js');
const T = I.creer(EN);

let ko = 0;
function verifier(quoi, ok, detail) {
  console.log('  ' + (ok ? 'ok   ' : 'RATE ') + quoi.padEnd(62) + (ok || detail == null ? '' : '  — ' + detail));
  if (!ok) ko++;
}
console.log('interface anglaise\n');

/* ---------- 1. la mecanique ---------- */
const cas = [
  ['Afficher le widget', 'Show widget'],
  ['Reglages…', 'Settings…'],
  ['22 000 titres', '22,000 tracks'],
  ['121,4', '121.4'],
  ['−1,5 %', '−1.5%'],
  ['4,95 €', '€4.95'],
  ['LIEU', 'VENUE'],
  ['· Cut sur le drop', '· Cut on the drop'],
  ['Licence : Essai (5 j)', 'License: Trial (5 d)']
];
for (const [fr, en] of cas) {
  const r = T.traduire(fr);
  verifier('« ' + fr + ' » → « ' + en + ' »', r === en, r);
}
const f = T.traduire('340 titres retires : fichier introuvable');
verifier('phrase fabriquee : les nombres suivent', /340/.test(f || '') && !/titres|retires/.test(f || ''), f);
verifier('une phrase inconnue n\'est pas massacree', T.traduire('Around the World') == null);

/* ---------- 2. le dictionnaire ---------- */
{
  const mauvais = [];
  for (const [k, v] of Object.entries(EN)) {
    if (typeof v !== 'string') { mauvais.push(k + ' (valeur non texte)'); continue; }
    const pk = new Set((k.match(/\{\d+\}/g) || []));
    for (const p of (v.match(/\{\d+\}/g) || [])) if (!pk.has(p)) mauvais.push(k + ' → ' + p + ' inconnu');
  }
  verifier('chaque {n} anglais existe dans la phrase francaise', mauvais.length === 0, mauvais.slice(0, 3).join(' | '));
  verifier('dictionnaire fourni (plus de 1 300 phrases)', Object.keys(EN).length > 1300, Object.keys(EN).length);
}

/* ---------- 2bis. l'italien et l'espagnol ---------- */
const AUTRES = { it: require('../src/ui/i18n-it.js'), es: require('../src/ui/i18n-es.js'),
  de: require('../src/ui/i18n-de.js'), pt: require('../src/ui/i18n-pt.js'), nl: require('../src/ui/i18n-nl.js') };
const JOURS = { it: ['1 giorno', '3 giorni'], es: ['1 día', '3 días'], de: ['1 Tag', '3 Tage'], pt: ['1 dia', '3 dias'], nl: ['1 dag', '3 dagen'] };
for (const [l, D] of Object.entries(AUTRES)) {
  const X = I.creer(D, l, EN);
  const mauvais = [];
  for (const [k, v] of Object.entries(D)) {
    const pk = new Set((k.match(/\{\d+\}/g) || []));
    for (const p of (v.match(/\{\d+\}/g) || [])) if (!pk.has(p)) mauvais.push(k + ' → ' + p);
    if (!(k in EN)) mauvais.push(k + ' inconnue en anglais');
  }
  verifier(l + ' : ' + Object.keys(D).length + ' phrases, chaque {n} existe', mauvais.length === 0 && Object.keys(D).length > 1800, mauvais.slice(0, 3).join(' | '));
  verifier(l + ' : les nombres gardent leur virgule', X.traduire('121,4') == null && X.traduire('4,95 €') == null);
  const un = X.traduire('1 jour'), deux = X.traduire('3 jours');
  verifier(l + ' : singulier et pluriel', un === JOURS[l][0] && deux === JOURS[l][1], un + ' / ' + deux);
  verifier(l + ' : un titre inconnu n\'est pas touche', X.traduire('Around the World') == null);
}

/* ---------- 3. le vrai widget, en anglais ---------- */
let chromium = null;
try { chromium = require('playwright').chromium; } catch (e) { try { chromium = require('playwright-core').chromium; } catch (e2) {} }
(async () => {
  if (!chromium) { console.log('  (playwright absent — rendu anglais non verifie)'); return fin(); }
  let b;
  for (const essai of [undefined, process.env.CHROMIUM, '/opt/pw-browsers/chromium',
                       '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']) {
    if (essai !== undefined && !essai) continue;
    try { b = await chromium.launch(essai ? { executablePath: essai } : undefined); break; } catch (e) {}
  }
  if (!b) { console.log('  (navigateur absent — rendu anglais non verifie)'); return fin(); }
  /* Le faux pont est celui de test-widget.js, repris tel quel. */
  const src = fs.readFileSync(path.join(__dirname, 'test-widget.js'), 'utf8');
  const debut = src.indexOf('await p.addInitScript(');
  const finI = src.indexOf('}, { styles: STYLES });', debut);
  const init = src.slice(debut + 'await p.addInitScript('.length, finI + 1);
for (const L of ['en', 'it', 'es', 'de', 'pt', 'nl']) {
  const p = await b.newPage({ viewport: { width: 344, height: 700 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(eval('(' + init + ')'), { styles: [] });
  await p.goto('file://' + path.join(__dirname, '..', 'src', 'ui', 'widget.html') + '?lang=' + L);
  await p.waitForTimeout(500);
  await p.evaluate(() => {
    window.__ecoute.now && window.__ecoute.now({ id: 1, title: 'Around the World', artist: 'Daft Punk',
      key: '8A', bpm: 121.4, energy: 7, how: 'deck', mesure: true });
    renderSug([{ id: 2, title: 'Voyage voyage', artist: 'Desireless', key: '8B', bpm: 132, energy: 8,
      total: 73, transition: 'Cut sur le drop', why: 'x', delta: 1.5, trend: 75, client: true, cloture: true,
      horsBulle: true, relance: true, deja: { texte: 'DÉJÀ PASSÉ', grave: true } }]);
  });
  await p.waitForTimeout(400);
  const r = await p.evaluate(L => {
    const fr = L === 'en' ? /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|pas|ton|ta|tes|dans|morceaux?|titres?|soir[ée]es?|r[ée]glages|biblioth[èe]que|essai|licence)\b/i
      : L === 'de' ? /[œ]|\b(les|pour|avec|pas|dans|morceaux?|titres?|soir[ée]es?|r[ée]glages|biblioth[èe]que|essai|licence|encore|jour)\b/i
      : /[œ]|\b(les|des|pour|avec|pas|dans|morceaux?|titres?|soir[ée]es?|r[ée]glages|biblioth[èe]que|essai|licence|encore|jour)\b/i;
    const out = [];
    const w = document.createTreeWalker(document.body, 4);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim();
      if (!t || !fr.test(t)) continue;
      let e = n.parentElement, brut = false;
      while (e) { if (e.hasAttribute('data-brut') || e.tagName === 'SCRIPT' || e.tagName === 'STYLE') { brut = true; break; } e = e.parentElement; }
      if (!brut) out.push(t);
    }
    return { reste: out, lang: document.documentElement.lang,
             titre: document.querySelector('#list .n') && document.querySelector('#list .n').textContent,
             badges: document.querySelector('#list .mm') && document.querySelector('#list .mm').textContent };
  }, L);
  verifier(L + ' : le widget s\'ouvre sans erreur', errs.length === 0 && r.lang === L, errs[0]);
  verifier(L + ' : aucun texte francais visible', r.reste.length === 0, r.reste.slice(0, 4).join(' | '));
  verifier(L + ' : le titre du morceau n\'est jamais traduit', r.titre === 'Voyage voyage', r.titre);
  const E = { en: ['CLOSER', 'REQUESTED', 'Cut on the drop'], it: ['CHIUSURA', 'RICHIESTO', 'Cut sul drop'], es: ['CIERRE', 'PEDIDO', 'Corte en el drop'],
    de: ['ABSCHLUSS', 'GEWÜNSCHT', 'Cut auf den Drop'], pt: ['FECHAMENTO', 'PEDIDO', 'Corte no drop'], nl: ['AFSLUITER', 'AANGEVRAAGD', 'Cut op de drop'] }[L];
  verifier(L + ' : les etiquettes suivent', E.every(x => r.badges.indexOf(x) >= 0), r.badges);
  await p.close();
  }
  await b.close();
  fin();
})().catch(e => { console.error(e); process.exit(1); });

function fin() {
  console.log('\n' + (ko ? ko + ' RATE(S)' : 'anglais : l\'interface parle anglais, et ne touche pas a la musique du DJ.'));
  process.exit(ko ? 1 : 0);
}
