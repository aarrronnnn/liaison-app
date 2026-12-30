'use strict';
/* La cle de secours et le message du client : les deux doivent marcher
   le jour ou personne n'a le temps de verifier. */
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../src/secours'), C = require('../src/clientlist'), engine = require('../src/engine');
let ko = 0;
const ok = (c, t, plus) => { console.log((c ? '  ok  ' : '  KO  ') + t + (c || plus === undefined ? '' : ' -> ' + JSON.stringify(plus))); if (!c) ko++; };

(async () => {
  console.log('--- le message du client');
  let r = C.parseMessage(`Coucou ! Voici nos envies :
[12/08/2026, 21:04] Marie: À passer absolument :
1. Daft Punk - Get Lucky
• Earth, Wind & Fire - September
🎶 Stand by Me
Perfect by Ed Sheeran https://open.spotify.com/track/xyz
Première danse : Perfect - Ed Sheeran

Surtout pas :
- La Macarena
- Patrick Sébastien - Les Sardines (3:12)`);
  ok(r.wanted.length === 5 && r.banned.length === 2, 'un message en français se range en deux listes', r);
  ok(r.wanted.some(x => x.title === 'Get Lucky' && x.artist === 'Daft Punk'), 'numéro retiré');
  ok(r.wanted.some(x => x.artist === 'Earth, Wind & Fire'), 'une virgule dans le nom ne coupe pas');
  ok(r.banned.some(x => x.title === 'Les Sardines'), 'durée et puce retirées', r.banned);
  ok(r.wanted.some(x => x.artist === 'Perfect' && x.title === 'Ed Sheeran'), 'le moment « Première danse » ne reste pas dans le titre', r.wanted);
  const l = [
    ['Must play:\nABBA - Dancing Queen\nDo not play:\nCha Cha Slide\nYMCA', 1, 2],
    ['Da mettere:\nRaffaella Carrà - Tanti auguri\nDa evitare:\nBella ciao', 1, 1],
    ['Para poner:\nRosalía - Despechá\nNo poner:\nLa Macarena', 1, 1],
    ['Unbedingt spielen:\nNena - 99 Luftballons\nAuf keinen Fall:\nHelene Fischer - Atemlos', 1, 1],
    ['Para tocar:\nAnitta - Envolver\nNão tocar:\nMichel Teló - Ai Se Eu Te Pego', 1, 1],
    ['Zeker draaien:\nHazes - Bloed, zweet en tranen\nNiet draaien:\nSnollebollekes - Links Rechts', 1, 1],
    ['Do not play: Macarena, YMCA, Cotton Eye Joe', 0, 3]
  ];
  for (const [t, w, b] of l) { const x = C.parseMessage(t); ok(x.wanted.length === w && x.banned.length === b, t.split('\n')[0], x); }
  r = C.parseMessage('Dança dos noivos: Ed Sheeran - Perfect');
  ok(r.wanted[0].artist === 'Ed Sheeran', 'le moment en portugais', r);
  r = C.parseMessage('Gotye - Somebody That I Used to Know\nNo Doubt - Don\'t Speak\nNever Gonna Give You Up\nAbsolutely Everybody\nVanessa Amorosi - Absolutely Everybody\nMust Be the Music\nPlease Don\'t Go\nBeastie Boys - No Sleep Till Brooklyn\nRequest Line', 'wanted');
  ok(r.wanted.length === 9 && !r.banned.length && !r.consignes, 'de vrais titres ne passent pas pour des consignes', r);
  r = C.parseMessage('Rick Astley - Never Gonna Give You Up\nYMCA', 'banned');
  ok(r.banned.length === 2, 'sans consigne, tout va dans la liste choisie');
  r = C.parseMessage('Track Name,Artist Name(s)\nGet Lucky,"Daft Punk, Pharrell"', 'wanted');
  ok(r.wanted.length === 1 && r.wanted[0].artist === 'Daft Punk', 'le CSV se lit toujours');
  ok(!C.parseMessage('').wanted.length, 'un message vide ne casse rien');
  const bib = [{ id: 1, title: 'Perfect', artist: 'Ed Sheeran' }, { id: 2, title: 'Stand by Me', artist: 'Ben E. King' }, { id: 3, title: 'Get Lucky', artist: 'Daft Punk' }];
  const m = C.resolve(C.parseMessage('Perfect by Ed Sheeran\nStand by Me\nPerfect - Ed Sheeran\nGet Lucky – Daft Punk').wanted, bib, engine.match);
  ok(m.matched.length === 4, '« titre by artiste » et l\'ordre inversé se retrouvent', m.missing);

  console.log('--- la clé de secours');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'secours-'));
  const src = path.join(T, 'm'), cle = path.join(T, 'cle'); fs.mkdirSync(src); fs.mkdirSync(cle);
  const f = (n, t) => { const p = path.join(src, n); fs.writeFileSync(p, Buffer.alloc(t, 7)); return p; };
  const ordre = [
    { title: 'AC/DC: Live?', artist: 'AC/DC', path: f('a.MP3', 5000), duration: 200 },
    { title: 'Même titre', artist: 'Été', path: f('b.flac', 9000), duration: 0 },
    { title: 'Même titre', artist: 'Été', path: f('c.flac', 9100), duration: 100 },
    { title: 'En streaming', artist: 'X', path: '' },
    { title: 'Disque débranché', artist: 'Y', path: path.join(src, 'absent.mp3') },
    { title: 'Vide', artist: 'Z', path: f('v.mp3', 0) },
    { title: 'x'.repeat(300) + '.', artist: '', path: f('d.wav', 10), duration: 1 }
  ];
  let avance = 0;
  r = await S.copier(ordre, cle, { nom: 'Marie & Luc / 2026', liste: 'la liste', avance: n => { avance = n; } });
  ok(r.ok && r.copies === 4 && avance === 4, 'les morceaux présents sont copiés', r);
  ok(r.manquants.length === 3, 'streaming, disque débranché et fichier vide sont annoncés', r.manquants);
  const dans = fs.readdirSync(r.dossier);
  ok(dans.includes('001 AC DC - AC DC Live.mp3') && dans.length === 6, 'noms lisibles par une clé FAT32', dans);
  ok(dans.every(n => n.length < 110), 'aucun nom trop long');
  const m3u = fs.readFileSync(path.join(r.dossier, '000 Playlist.m3u8'), 'utf8').split('\n').filter(x => x && x[0] !== '#');
  ok(m3u.length === 4 && m3u.every(n => fs.existsSync(path.join(r.dossier, n))), 'la playlist pointe vers les copies');
  ok(fs.readFileSync(ordre[0].path).length === 5000, 'les originaux ne bougent pas');
  const r2 = await S.copier(ordre, cle, { nom: 'Marie & Luc / 2026' });
  ok(r2.dossier !== r.dossier && fs.readdirSync(r.dossier).length === 6, 'une deuxième copie n\'écrase pas la première');
  r = await S.copier([{ title: 'a', path: '' }], cle, {});
  ok(!r.ok && r.raison === 'aucun', 'rien à copier : on le dit, sans créer de dossier');
  const vrai = fs.promises.statfs; fs.promises.statfs = async () => ({ bavail: 10, bsize: 512 });
  r = await S.copier(ordre, cle, { nom: 'petite' }); fs.promises.statfs = vrai;
  ok(!r.ok && r.raison === 'place' && !fs.existsSync(path.join(cle, 'Liaison - petite')), 'clé trop petite : refusé avant de commencer');
  fs.rmSync(T, { recursive: true, force: true });
  console.log(ko ? '\n' + ko + ' ÉCHEC(S)' : '\nTout passe.');
  process.exit(ko ? 1 : 0);
})();
