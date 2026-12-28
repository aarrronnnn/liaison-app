'use strict';
/* ============================================================
   De cote : « celui-la, je le passe tout a l'heure » (1.10.0).

   En lisant une centaine de videos de DJ, le geste revient partout :
   la « tag list » des CDJ, une playlist « demandes » qu'on vide en fin
   de nuit, un titre qu'on oublie parce que l'invite est reparti. Les
   propositions de Liaison changent a chaque morceau ; ce qui etait bon
   il y a dix minutes disparaissait avec elles.

   Ici on ne fait que tenir la liste. Dire si un titre se cale
   MAINTENANT revient au moteur (main.js le lui demande) : c'est tout
   l'interet, la liste se reveille au bon moment.

   La cle est le chemin du fichier, pas l'identifiant : celui-ci change
   a chaque relecture de la bibliotheque.
   ============================================================ */
const MAX = 12;
const DUREE = 16 * 3600 * 1000;      /* une nuit ; au-dela ce n'est plus la meme soiree */

const cleDe = t => String((t && t.path) || '') || ((t && t.title || '') + '|' + (t && t.artist || '')).toLowerCase();

/** Relit ce qui vient du disque : jamais d'exception, jamais de vieux titre. */
function nettoyer(brut, maintenant) {
  const n = maintenant || Date.now(), vus = new Set(), out = [];
  for (const x of Array.isArray(brut) ? brut : []) {
    if (!x || typeof x.cle !== 'string' || !x.cle || vus.has(x.cle)) continue;
    const at = Number(x.at);
    if (!isFinite(at) || at > n + 60000 || n - at > DUREE) continue;
    vus.add(x.cle); out.push({ cle: x.cle, at: at });
  }
  return out.slice(0, MAX);
}

/** Pose un titre, ou le retire s'il y est deja.
 *  @returns {{liste:Array, dedans:boolean, pleine:boolean}} */
function basculer(liste, piste, maintenant) {
  const cle = cleDe(piste), reste = liste.filter(x => x.cle !== cle);
  if (reste.length !== liste.length) return { liste: reste, dedans: false, pleine: false };
  if (liste.length >= MAX) return { liste: liste, dedans: false, pleine: true };
  return { liste: liste.concat({ cle: cle, at: maintenant || Date.now() }), dedans: true, pleine: false };
}

/** Un titre joue APRES avoir ete mis de cote a servi : il s'en va. */
function sansJoues(liste, joueA) {
  return liste.filter(x => !(joueA(x.cle) > x.at));
}

module.exports = { MAX, DUREE, cleDe, nettoyer, basculer, sansJoues };
