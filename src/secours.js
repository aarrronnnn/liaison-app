'use strict';
/* ============================================================
   Liaison — la cle de secours.

   La peur numero un d'un DJ n'est pas de manquer d'idees : c'est
   l'ordinateur qui fige au milieu de la premiere danse. Tous ceux
   qui l'ont vecu racontent la meme chose — dix secondes de silence,
   puis on cherche un cable, un telephone, n'importe quoi qui joue.

   Liaison a deja choisi les titres de la soiree. Elle les copie dans
   un dossier, numerotes dans l'ordre, avec leur liste : ce dossier se
   lit sur une platine, un autre ordinateur ou un telephone, sans
   Liaison et sans logiciel de mix.

   Deux regles :
     — on ne touche jamais aux originaux, et on n'ecrase rien : un
       dossier qui existe deja recoit un petit frere numerote ;
     — on dit ce qui MANQUE. Un titre en streaming n'a pas de fichier,
       et le decouvrir le soir de la panne serait la pire des farces.
   ============================================================ */
const fs = require('fs');
const path = require('path');

/* FAT32 et exFAT, les formats des cles que lisent les platines,
   refusent ces caracteres, et Windows refuse un point final. */
function nomSur(s, max) {
  return String(s || '').normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
    .slice(0, max || 90).replace(/[. ]+$/, '');
}

function nomFichier(x, i) {
  const ext = path.extname(String(x.path || '')).toLowerCase().replace(/[^.a-z0-9]/g, '');
  const nom = nomSur((x.artist ? x.artist + ' - ' : '') + (x.title || ''), 90) || 'Titre';
  return String(i).padStart(3, '0') + ' ' + nom + ext;
}

async function dossierLibre(parent, nom) {
  for (let i = 1; i < 100; i++) {
    const d = path.join(parent, i === 1 ? nom : nom + ' ' + i);
    try { await fs.promises.mkdir(d); return d; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Trop de dossiers du même nom.');
}

/**
 * @param {Array} ordre les morceaux de la preparation, dans l'ordre
 * @param {string} parent dossier choisi par le DJ
 * @param {{nom?:string, liste?:string, avance?:function}} [opt]
 * @returns {Promise<object>} dossier, copies, octets, manquants, plein
 */
async function copier(ordre, parent, opt) {
  opt = opt || {};
  const aCopier = [], manquants = [];
  let besoin = 0;
  for (const x of ordre || []) {
    let st = null;
    if (x.path) { try { st = await fs.promises.stat(x.path); } catch (e) {} }
    if (!st || !st.isFile() || !st.size) { manquants.push({ artist: x.artist || '', title: x.title || '' }); continue; }
    aCopier.push({ x: x, taille: st.size }); besoin += st.size;
  }
  if (!aCopier.length) return { ok: false, raison: 'aucun', manquants: manquants };

  /* La place se verifie AVANT : une cle remplie a moitie rassure a tort. */
  try {
    const s = await fs.promises.statfs(parent);
    const libre = Number(s.bavail) * Number(s.bsize);
    if (libre > 0 && libre < besoin * 1.02 + 1e6) return { ok: false, raison: 'place', besoin: besoin, libre: libre };
  } catch (e) { /* le disque ne sait pas le dire : la copie le dira */ }

  const dossier = await dossierLibre(parent, nomSur(opt.nom && opt.nom !== 'Liaison' ? 'Liaison - ' + opt.nom : 'Liaison', 60));
  const m3u = ['#EXTM3U'];
  let copies = 0, octets = 0, plein = false;
  for (const c of aCopier) {
    const f = nomFichier(c.x, copies + 1), dest = path.join(dossier, f);
    try {
      await fs.promises.copyFile(c.x.path, dest, fs.constants.COPYFILE_EXCL);
      /* une copie tronquee se joue dix secondes puis s'arrete : pire que rien */
      if ((await fs.promises.stat(dest)).size !== c.taille) throw Object.assign(new Error('tronque'), { code: 'TRONQUE' });
    } catch (e) {
      try { await fs.promises.unlink(dest); } catch (er) {}
      manquants.push({ artist: c.x.artist || '', title: c.x.title || '' });
      if (e.code === 'ENOSPC') { plein = true; break; }
      continue;
    }
    copies++; octets += c.taille;
    m3u.push('#EXTINF:' + (c.x.duration > 0 ? Math.round(c.x.duration) : -1) + ',' + (c.x.artist ? c.x.artist + ' - ' : '') + c.x.title, f);
    if (opt.avance) opt.avance(copies, aCopier.length);
  }
  if (copies) {
    try {
      await fs.promises.writeFile(path.join(dossier, '000 Playlist.m3u8'), m3u.join('\n') + '\n', 'utf8');
      if (opt.liste) await fs.promises.writeFile(path.join(dossier, '000 Liste.txt'), opt.liste, 'utf8');
    } catch (e) {}
  }
  return { ok: copies > 0, raison: copies ? null : 'ecriture', dossier: dossier, copies: copies, octets: octets, manquants: manquants, plein: plein };
}

module.exports = { copier, nomSur, nomFichier };
