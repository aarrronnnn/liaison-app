'use strict';
/* Quelle version proposer, ce qui ne se joue pas seul, et la decennie. */
const V = require('../src/versions'), E = require('../src/engine'), F = require('../src/filters');
let ko = 0;
const verifier = (q, ok, d) => { console.log('  ' + (ok ? 'ok   ' : 'RATE ') + q.padEnd(66) + (ok || d == null ? '' : '  — ' + d)); if (!ok) ko++; };
console.log('\n- Versions et decennies -\n');
const lire = (title, artist, tags) => V.typeDe({ title, artist: artist || 'X', tags: tags || [] });
for (const [t, a, tags, v] of [
  ['Get Lucky (Acapella)', 'Daft Punk', [], 'acapella'], ['One Dance - A Cappella', 'Drake', [], 'acapella'],
  ['Acapella', 'Kelis', [], null], ['Kelis - Acapella', 'Kelis', [], null], ['Acapella (Extended Mix)', 'Kelis', [], 'extended'],
  ['Yeah! (Clean Intro)', 'Usher', [], 'intro'], ['Intro', 'The xx', [], null], ['Sandstorm - Radio Edit', 'Darude', [], 'radio'],
  ['Radio Ga Ga', 'Queen', [], null], ['Video Killed The Radio Star', 'The Buggles', [], null],
  ['Hello (Karaoke Version)', 'Studio', [], 'karaoke'], ['Boucle 12', 'x', ['DJ Tools'], 'outil'],
  ['Flat Beat (Instrumental)', 'Mr. Oizo', [], 'instrumental'], ['On The Radio (Remastered)', 'Donna Summer', [], null]])
  verifier('« ' + t + ' » : ' + (v || 'rien'), lire(t, a, tags) === v, lire(t, a, tags));
verifier('un titre court n\'affiche pas ce qu\'il dit deja', V.etiquette({ title: 'Yeah! (Clean Intro)', artist: 'Usher' }) === null);
verifier('un titre long l\'affiche', V.etiquette({ title: 'I Wanna Dance With Somebody (Clean Intro)', artist: 'W' }) === 'INTRO');

let n = 0;
const M = (title, artist, o) => Object.assign({ id: ++n, title, artist, bpm: 124, key: '8A', energy: 6, timbre: [5, 5, 5], tags: ['House'],
  analyzed: true, duration: 210, pop: 50, path: '/m/' + n + '.mp3', year: 2015 }, o);
const cur = M('En cours', 'Quelqu\'un');
const biblio = [cur];
for (let i = 0; i < 6; i++) biblio.push(M('Titre ' + i, 'Artiste ' + i, { energy: 5 }));
const vip = M('Grand Tube (Acapella)', 'Star', { pop: 99, energy: 7 });
biblio.push(vip);
const opt = { arc: 'hold', limit: 5 };
const noms = l => l.map(x => x.track.title);
let s = E.suggest(cur, biblio, opt);
verifier('une acapella ne sort pas quand il y a de vrais titres', s.length === 5 && !noms(s).includes(vip.title), noms(s).join(' | '));
s = E.suggest(cur, [cur, vip], opt);
verifier('mais elle n\'est pas jetee : seule, elle reste proposee', s.length === 1);
s = E.suggest(cur, biblio, Object.assign({ wanted: new Set([vip.id]) }, opt));
verifier('demandee par le client, elle sort', noms(s).includes(vip.title));
verifier('SOS ne propose jamais une acapella', !noms(E.rescue(cur, biblio, { limit: 5 })).includes(vip.title));

const radio = M('Night Drive (Radio Edit)', 'Duo', { duration: 190, pop: 80 }), ext = M('Night Drive (Extended Mix)', 'Duo', { duration: 380, pop: 60 });
const b2 = biblio.concat([radio, ext]);
const qui = v => { const l = E.suggest(cur, b2, Object.assign({ version: v }, opt)); const x = l.filter(r => /Night Drive/.test(r.track.title)); return { t: x.map(r => r.track), rang: l.findIndex(r => /Night Drive/.test(r.track.title)), l }; };
const libre = qui(''), longue = qui('longue'), courte = qui('courte');
verifier('preference longue : l\'extended', longue.t.length === 1 && longue.t[0] === ext);
verifier('preference courte : le radio edit', courte.t.length === 1 && courte.t[0] === radio);
verifier('la chanson garde sa place dans la liste', longue.rang === libre.rang && courte.rang === libre.rang);
verifier('la liste garde sa longueur', longue.l.length === libre.l.length);
const a1 = { title: 'Same', artist: 'A', duration: 200 }, a2 = { title: 'Same', artist: 'A', duration: 330 };
verifier('sans mention, la duree tranche', V.mieux(a1, a2, 'longue') && !V.mieux(a2, a1, 'longue') && V.mieux(a2, a1, 'courte'));
verifier('un instrumental ne remplace pas une version chantee', !V.mieux({ title: 'S', artist: 'A', duration: 200 }, { title: 'S (Instrumental)', artist: 'A', duration: 400 }, 'longue'));
const loin = M('Night Drive (Extended Mix)', 'Duo', { duration: 380, key: '2B', bpm: 127.5, energy: 1 });
const l3 = E.suggest(cur, biblio.concat([radio, loin]), Object.assign({ version: 'longue' }, opt));
verifier('on ne troque pas un bon enchainement contre une intro', l3.some(r => r.track === radio) || !l3.some(r => r.track === loin), noms(l3).join(' | '));

const L = [];
for (let i = 0; i < 40; i++) L.push(M('D' + i, 'A' + i, { year: 1975 + i }));
L.push(M('Sans annee', 'Z', { year: null }), M('Reedition', 'Z', { year: 1985, anneeIncertaine: true }));
const D = F.decenniesDuDJ(L);
verifier('decennies lues dans la bibliotheque', D.map(x => x.d).join() === '1970,1980,1990,2000,2010' && D[1].n === 10, JSON.stringify(D));
const r80 = F.apply(L, { decennies: [1980] });
verifier('« 1980 » ne garde que 1980 a 1989', r80.tracks.length === 10 && r80.tracks.every(t => t.year >= 1980 && t.year < 1990 && !t.anneeIncertaine));
verifier('une decennie absente ne vide pas la liste', F.apply(L, { decennies: [1950] }).vide === true);
verifier('la decennie retombe au morceau suivant', F.INSTANT.includes('decennies'));
/* le contrat entre les trois fichiers */
const fs = require('fs'), path = require('path'), txt = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
const w = txt('ui/widget.html'), m = txt('main.js'), pr = txt('preload.js');
verifier('le widget, le pont et main.js parlent du meme filtre', /filterDecennies/.test(w) && /filters:decennies/.test(pr) && /filters:decennies/.test(m) && /fDecennies/.test(w) && /a\('fDecennies'\)/.test(m) && /fVersion/.test(w) && /a\('fVersion'\)/.test(m));
console.log(ko ? '\n' + ko + ' RATE\n' : '\nversions : la bonne, a la bonne place.\n');
process.exit(ko ? 1 : 0);
