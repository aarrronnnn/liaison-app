'use strict';
/* ============================================================
   De cote et valeurs sures (1.10.0).

   Deux gestes que les DJ font a la main, et qu'on tient ici :
   garder un titre pour plus tard, et avoir une liste qui ne rate
   jamais. Le premier se perd au redemarrage si on l'oublie ; le
   second ne sert a rien si nos calculs passent devant.
   ============================================================ */
const decote = require('../src/decote');
const engine = require('../src/engine');
let ko = 0;
const verifier = (n, ok, d) => { if (!ok) ko++; console.log((ok ? '  ok   ' : '  RATE ') + n + (ok || !d ? '' : '  — ' + d)); };

const H = 3600 * 1000, N = 1800000000000;
const t = i => ({ path: '/m/' + i + '.mp3', title: 'T' + i, artist: 'A' });
let l = [];
for (let i = 0; i < decote.MAX; i++) l = decote.basculer(l, t(i), N).liste;
verifier('1. on garde douze titres', l.length === 12);
const p = decote.basculer(l, t(99), N);
verifier('2. le treizieme est refuse, et on le dit', p.pleine && p.liste.length === 12);
const r = decote.basculer(l, t(3), N);
verifier('3. rappuyer retire', !r.dedans && r.liste.length === 11 && !r.liste.some(x => x.cle === '/m/3.mp3'));
verifier('4. la liste d\'hier ne revient pas', decote.nettoyer(l, N + 17 * H).length === 0 && decote.nettoyer(l, N + 5 * H).length === 12);
verifier('5. un fichier abime ne casse rien', [null, 3, 'x', {}, [null, { cle: 4 }, { cle: 'a', at: 'hier' }, { cle: 'a', at: NaN }]].every(x => decote.nettoyer(x, N).length === 0));
verifier('6. un titre joue apres s\'en va, joue avant il reste', decote.sansJoues(l, k => k === '/m/1.mp3' ? N + 1 : k === '/m/2.mp3' ? N - 1 : 0).length === 11);

/* --- valeurs sures --- */
const piste = (id, o) => Object.assign({ id: id, title: 'Titre ' + id, artist: 'Artiste ' + id, path: '/m/' + id, key: '8A', bpm: 124, energy: 9, dur: 240, genre: 'House', analyzed: true, popularity: 90 }, o);
const cur = piste(1, { energy: 7 });
const bib = [cur, piste(2), piste(3), piste(4), piste(5),
  piste(10, { energy: 4, popularity: 5, key: '2B' }), piste(11, { energy: 9, bpm: 129 }), piste(12, { bpm: 150 }), piste(13, { disparu: true })];
engine.finalize && bib.forEach(x => { x.analyzed = true; });
const sans = engine.rescue(cur, bib, { limit: 3 }).map(x => x.track.id);
const avec = engine.rescue(cur, bib, { limit: 3, sures: new Set([10, 11, 12, 13]) });
verifier('7. temoin : sans liste, le titre discret n\'est pas propose', !sans.includes(10) && !sans.includes(11), sans.join());
verifier('8. avec la liste, ses titres passent devant', avec.slice(0, 2).map(x => x.track.id).sort().join() === '10,11', avec.map(x => x.track.id).join());
verifier('9. et le reste complete', avec.length === 3 && !avec[2].sure);
verifier('10. le tempo impossible et le fichier parti restent dehors', !avec.some(x => x.track.id === 12 || x.track.id === 13));
verifier('11. le widget sait pourquoi il est la', avec[0].why === 'Dans tes valeurs sûres', avec[0].why);
console.log(ko ? ko + ' defaut(s)' : 'de cote et valeurs sures : tout tient');
process.exit(ko ? 1 : 0);
