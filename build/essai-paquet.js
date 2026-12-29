'use strict';
/* ============================================================
   LE PAQUET QUE LE DJ INSTALLE, OUVERT POUR DE VRAI.

   Les fusibles d'Electron (afterPack.js) interdisent de piloter
   l'application empaquetee, et c'est voulu. On la regarde donc de
   l'exterieur : elle demarre sur un profil neuf, elle tient, et elle
   a lu la base Serato posee a cote. Un module oublie dans le paquet
   ou un binaire de la mauvaise architecture s'arrete ici, pas chez
   le DJ.   node build/essai-paquet.js <binaire>
   ============================================================ */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const BIN = process.argv[2];
if (!BIN || !fs.existsSync(BIN)) { console.log('::error::binaire introuvable : ' + BIN); process.exit(1); }
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'liaison-paquet-')));
const M = path.join(TMP, 'Musique'), P = path.join(TMP, 'profil');
fs.mkdirSync(P);
require('./_faux-disque').poser(M, 24, 'Paquet');
let sorti = null, dit = '';
const pr = spawn(BIN, ['--user-data-dir=' + P].concat(process.platform === 'linux' ? ['--no-sandbox'] : []),
  { env: Object.assign({}, process.env, { LIAISON_MUSIQUE: M, LIAISON_API: 'http://127.0.0.1:9' }) });
pr.on('exit', c => { sorti = c == null ? 'signal' : c; }); pr.on('error', e => { sorti = e.message; });
for (const f of [pr.stdout, pr.stderr]) f.on('data', d => { dit += d; });
const lu = () => fs.readdirSync(P).filter(f => /\.(json|jsonl|bin|gz)$/.test(f)).some(f => { try { return fs.readFileSync(path.join(P, f), 'utf8').includes('Paquet 7'); } catch (e) { return false; } });
const fin = Date.now() + 90000;
const tic = setInterval(() => {
  const ok = lu();
  if (!ok && sorti == null && Date.now() < fin) return;
  clearInterval(tic);
  setTimeout(() => {
    const vivant = sorti == null;
    console.log('  ' + (vivant ? 'ok   ' : 'RATE ') + 'l\'application installee demarre et tient' + (vivant ? '' : '  (sortie ' + sorti + ')'));
    console.log('  ' + (ok ? 'ok   ' : 'RATE ') + 'elle a lu la bibliotheque et analyse l\'audio');
    if (process.env.DETAIL || !vivant || !ok) console.log('fichiers : ' + fs.readdirSync(P).join(', ') + '\n' + dit.slice(-2500));
    try { pr.kill('SIGKILL'); } catch (e) {}
    process.exit(vivant && ok ? 0 : 1);
  }, 4000);
}, 1000);
