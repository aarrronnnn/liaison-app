'use strict';
/* Une bibliotheque Serato fabriquee, avec de vrais fichiers audio :
   ce qu'il faut pour ouvrir Liaison comme chez un DJ, sans mettre de
   musique dans le depot. Sert a essai-reel.js et essai-paquet.js. */
const fs = require('fs'), path = require('path');
const S = require('../src/serato-db');

/* Vingt-quatre secondes de grosse caisse et de basse : assez pour que
   l'analyse lise un vrai fichier, sans mettre de musique au depot. */
function wav(bpm, note) {
  const fe = 11025, n = fe * 24, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(fe, 24); b.writeUInt32LE(fe * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  const t0 = 60 / bpm;
  for (let i = 0; i < n; i++) {
    const t = i / fe, p = t % t0;
    const v = Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-p * 30)) * p) * Math.exp(-p * 9) * 0.6 + Math.sin(2 * Math.PI * note * t) * 0.18;
    b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
  }
  return b;
}

/** Ecrit n titres « <nom> 1..n » et leur base dans `dossier`. */
function poser(dossier, n, nom) {
  fs.mkdirSync(path.join(dossier, '_Serato_'), { recursive: true });
  const T = [];
  for (let i = 0; i < n; i++) {
    const bpm = 120 + (i % 8), f = path.join(dossier, nom + ' ' + (i + 1) + (i % 5 ? '' : ' été') + '.wav');
    fs.writeFileSync(f, wav(bpm, 110 * Math.pow(2, (i % 5) / 12)));
    T.push({ path: f.replace(/\\/g, '/').replace(/^[A-Za-z]:\//, '/'), title: nom + ' ' + (i + 1), artist: 'Artiste ' + (i % 9),
      genre: ['House', 'Disco', 'Tech House', 'Funk'][i % 4], bpm: bpm, key: ['Am', 'Em', 'C', 'G'][i % 4], len: '05:20', year: 1990 + i });
  }
  fs.writeFileSync(path.join(dossier, '_Serato_', 'database V2'), S.buildTestDatabase(T));
  return T;
}
module.exports = { poser };
