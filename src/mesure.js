'use strict';
/* ============================================================
   COMPTER SANS RECONNAITRE PERSONNE.

   Des centaines de telechargements, une vente, et aucun moyen de
   savoir combien d'installations ont vu un deck, ni combien ont
   joue une soiree. Ce module repond a cette question-la et a
   aucune autre.

   Il repose sur les memes regles que incidents.js :

   1. RIEN AVANT D'AVOIR PREVENU. La fenetre d'accueil le dit et
      porte la case. Tant qu'elle n'a pas ete vue, config.mesure
      n'existe pas et rien ne part. Une installation anterieure a
      cette version ne l'a jamais vue : elle n'envoie donc rien.
   2. JAMAIS PENDANT UN SET. L'envoi n'a lieu que si aucun logiciel
      de mix n'est ouvert. « Aucune requete reseau pendant le set »
      reste vrai.
   3. AUCUN IDENTIFIANT. Pas de numero d'installation, pas de cle,
      pas d'empreinte. Le serveur ne garde que des totaux par jour :
      deux etapes d'un meme DJ n'y sont pas reliees.
   4. UNE ETAPE PART UNE SEULE FOIS. Ce n'est pas un suivi d'usage :
      sept evenements au plus dans toute la vie d'une installation.
   ============================================================ */
const path = require('path');

const ETAPES = ['premier', 'demo', 'biblio', 'deck', 'soiree1', 'soiree2', 'retour7'];
const SEPT_JOURS = 7 * 24 * 3600 * 1000;

const fichier = dossier => path.join(dossier, 'mesure.json');

function lire(ecrire, dossier) {
  let d = null;
  try { d = ecrire.lireJSON(fichier(dossier), null); } catch (e) {}
  const o = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  return {
    faites: o.faites && typeof o.faites === 'object' && !Array.isArray(o.faites) ? o.faites : {},
    attente: (Array.isArray(o.attente) ? o.attente : []).filter(x => ETAPES.includes(x))
  };
}
function garder(ecrire, dossier, d) { try { ecrire.ecrireJSON(fichier(dossier), d); } catch (e) {} }

/** Met une etape de cote. @returns {boolean} vrai si elle est nouvelle */
function noter(ecrire, dossier, accord, etape) {
  if (accord !== 'oui' || !ETAPES.includes(etape)) return false;
  const d = lire(ecrire, dossier);
  if (d.faites[etape] || d.attente.includes(etape)) return false;
  d.attente.push(etape);
  garder(ecrire, dossier, d);
  return true;
}

/** L'enveloppe, et rien d'autre : ces quatre champs-la. */
function charge(attente, version, plateforme, langue) {
  return {
    etapes: attente.filter(x => ETAPES.includes(x)),
    v: String(version || '').replace(/[^0-9.]/g, '').slice(0, 12),
    os: plateforme === 'darwin' ? 'mac' : plateforme === 'win32' ? 'win' : 'autre',
    l: ['fr', 'en', 'it', 'es', 'de', 'pt', 'nl'].includes(langue) ? langue : 'fr'
  };
}

/**
 * Envoie ce qui attend, si c'est permis MAINTENANT.
 * @param {{ecrire, dossier, accord, enSet:boolean, version, plateforme, langue,
 *          envoyer:(charge)=>Promise<{code:number}>, quand?:number}} o
 * @returns {Promise<number>} le nombre d'etapes parties
 */
async function partir(o) {
  if (o.accord !== 'oui' || o.enSet) return 0;
  const d = lire(o.ecrire, o.dossier);
  if (!d.attente.length) return 0;
  const lot = d.attente.slice();
  let r = null;
  try { r = await o.envoyer(charge(lot, o.version, o.plateforme, o.langue)); } catch (e) { return 0; }
  if (!r || r.code < 200 || r.code >= 300) return 0;      /* repartira plus tard */
  const apres = lire(o.ecrire, o.dossier), t = o.quand || Date.now();
  for (const e of lot) apres.faites[e] = t;
  apres.attente = apres.attente.filter(e => !lot.includes(e));
  garder(o.ecrire, o.dossier, apres);
  return lot.length;
}

/** Refuser efface aussi ce qui attendait. */
function oublier(ecrire, dossier) {
  const d = lire(ecrire, dossier);
  d.attente = [];
  garder(ecrire, dossier, d);
}

function retourDu(ecrire, dossier, quand) {
  const p = lire(ecrire, dossier).faites.premier;
  return !!p && (quand || Date.now()) - p >= SEPT_JOURS;
}

module.exports = { ETAPES, lire, noter, charge, partir, oublier, retourDu };
