'use strict';
/* Le contexte de depart suit le pays de l'ordinateur (src/pays.js), et
   chaque langue a ses mots partout ou l'app n'utilise pas le dictionnaire. */
const fs = require('fs'), path = require('path');
const { paysDeDepart } = require('../src/pays');
const L = require('../src/locales');
let ko = 0;
const v = (q, ok, d) => { console.log('  ' + (ok ? 'ok   ' : 'RATE ') + q + (ok ? '' : '  — ' + d)); if (!ok) ko++; };
console.log('pays et langues\n');
for (const [r, l, att] of [['FR', 'fr', 'fr'], ['DE', 'de', 'de'], ['GB', 'en', 'uk'], ['US', 'en', 'us'], ['BR', 'pt', 'br'], ['PT', 'pt', 'pt'],
  ['NL', 'nl', 'nl'], ['AT', 'de', 'de'], ['MX', 'es', 'es'], ['CH', 'it', 'ch'], ['BE', 'nl', 'be'], ['AU', 'en', 'uk'],
  ['JP', 'en', 'us'], ['', 'de', 'de'], ['', '', 'us'], ['PL', 'en', 'us']])
  v((r || '(inconnu)') + ' / ' + (l || '-') + ' → ' + att, paysDeDepart(r, l) === att, paysDeDepart(r, l));
v('chaque pays de depart a un contexte', L.COUNTRIES.every(c => L.byId(c.id + '-club').country === c.id));
const LG = ['fr', 'en', 'it', 'es', 'de', 'pt', 'nl'];
const lire = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const T = require('../src/ui/carte.js').TXT, cles = Object.keys(T.fr).sort().join();
for (const l of LG) v('carte de soiree en ' + l, T[l] && Object.keys(T[l]).sort().join() === cles, 'mots manquants');
const { htmlAffiche } = require('../src/affiche');
const aff = LG.map(l => htmlAffiche({ svg: '', nom: 'x', url: 'u', lang: l, local: true, police: f => f }));
v('l\'affiche a sept textes differents', new Set(aff).size === 7, new Set(aff).size);
const inv = lire('ui/invites.html'), bloc = inv.slice(inv.indexOf('var MOTS = '), inv.indexOf('var M = MOTS[LG];'));
const M = new Function(bloc + ';return MOTS')(), kI = Object.keys(M.en).sort().join();
for (const l of LG) v('page des invites en ' + l, M[l] && Object.keys(M[l]).sort().join() === kI, 'mots manquants');
console.log('\n' + (ko ? ko + ' RATE(S)' : 'pays et langues : chacun part de chez lui.'));
process.exit(ko ? 1 : 0);
