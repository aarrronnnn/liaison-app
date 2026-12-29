'use strict';
/* ============================================================
   LE PAYS DE DEPART.

   Jusqu'a la 1.10, toute premiere ouverture reglait le contexte sur
   « France, club » — a Berlin, a Sao Paulo ou a Chicago. Un DJ qui
   n'ouvre pas les reglages recevait donc des propositions penchees
   vers la french touch et la variete, sans savoir pourquoi.

   On lit maintenant la region de l'ordinateur, une seule fois, au tout
   premier lancement. Un pays sans contexte a lui prend le plus proche
   par la langue ou la scene ; sinon la langue decide. Rien n'est
   envoye nulle part, et le DJ change tout dans les reglages.
   ============================================================ */
const { COUNTRIES } = require('./locales');
const CONNUS = new Set(COUNTRIES.map(c => c.id));
const VOISINS = { gb: 'uk', ie: 'uk', au: 'uk', nz: 'uk', at: 'de', li: 'ch', lu: 'be',
  mc: 'fr', re: 'fr', gp: 'fr', mq: 'fr', gf: 'fr', sm: 'it', ad: 'es', ao: 'pt', mz: 'pt', cv: 'pt',
  mx: 'es', ar: 'es', co: 'es', cl: 'es', pe: 'es', uy: 'es', py: 'es', bo: 'es', ec: 'es', ve: 'es',
  cr: 'es', pa: 'es', do: 'es', gt: 'es', hn: 'es', ni: 'es', sv: 'es', pr: 'es', cu: 'es', sr: 'nl', aw: 'nl', cw: 'nl' };
const PAR_LANGUE = { fr: 'fr', it: 'it', es: 'es', de: 'de', pt: 'br', nl: 'nl' };

function paysDeDepart(region, langue) {
  const r = String(region || '').trim().toLowerCase();
  if (CONNUS.has(r)) return r;
  if (VOISINS[r]) return VOISINS[r];
  return PAR_LANGUE[String(langue || '').slice(0, 2).toLowerCase()] || 'us';
}
module.exports = { paysDeDepart };
