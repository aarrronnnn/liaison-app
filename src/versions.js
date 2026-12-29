'use strict';
/* ============================================================
   QUELLE VERSION DE LA CHANSON ?

   Le sujet dont les DJ parlent le plus (37 videos sur 112 dans la
   veille de decembre 2026) : intro edit, extended, radio, acapella.

   Le moteur savait que deux fichiers sont la meme chanson et n'en
   gardait qu'un — celui qui avait la meilleure note, donc au
   hasard : un DJ de club recevait le radio edit quand l'extended
   dormait a cote. Et une acapella, meme tempo et meme tonalite que
   le reste, pouvait sortir en tete des « morceaux suivants » : une
   voix toute seule sur la piste.

   Ce fichier ne lit que ce que le DJ a ecrit : une parenthese, un
   crochet, un tiret, ou une etiquette de genre. « Acapella » de
   Kelis est une chanson, pas une acapella. Dans le doute, null.
   ============================================================ */

const genres = require('./genres');

/* Ce qui ne se joue pas seul : range derriere, jamais jete. */
const OUTILS = new Set(['acapella', 'karaoke', 'outil']);

const TYPES = [
  ['acapella', /\ba\s?cap+ell?a\b|\bacap\b|\bvocals? only\b/i],
  ['karaoke', /\bkaraok[eé]\b|\bmade popular by\b|\boriginally performed by\b|\bin the style of\b/i],
  ['outil', /\bdj\s?tools?\b|\bscratch tools?\b|\bdrum (?:loop|break)s?\b|\bsound effects?\b|^(?:tools?|loops?|samples?|fx|sfx|drums? only|beat only)$/i],
  ['instrumental', /\binstrumental[e]?\b|\binstru\b|\bstrumentale\b/i],
  ['intro', /\b(?:dj|clean|dirty|club|short|quick|extended|\d+\s?(?:bar|beat|mesures))\s*intro\b|\bintro\s*(?:edit|clean|dirty|version|mix|outro)?$|^intro\b/i],
  ['extended', /\bextended\b|\bclub (?:mix|version)\b|\b12(?:''|"|\s?inch)|\blong version\b|\bversion longue\b/i],
  ['radio', /\bradio\b|\bshort (?:edit|version|mix)\b|\bsingle (?:edit|version)\b|\bquick\s?hit\b|\bversion courte\b/i]
];
const GENRES_OUTILS = Object.assign(Object.create(null), {
  'acapella': 'acapella', 'acapellas': 'acapella', 'a cappella': 'acapella', 'acappella': 'acapella',
  'karaoke': 'karaoke', 'dj tool': 'outil', 'dj tools': 'outil', 'sound effects': 'outil',
  'samples': 'outil', 'loops': 'outil', 'scratch': 'outil', 'jingle': 'outil', 'jingles': 'outil'
});

const ETIQUETTES = { acapella: 'ACAPELLA', karaoke: 'KARAOKÉ', outil: 'OUTIL DJ',
                     instrumental: 'INSTRU', intro: 'INTRO', extended: 'EXTENDED', radio: 'RADIO' };

/* Les morceaux de titre qui designent une version : l'interieur des
   parentheses et des crochets, et ce qui suit le dernier tiret —
   sauf si ce qui precede est l'artiste (« Kelis - Acapella »). */
function segments(t) {
  const titre = String(t.title || '');
  const out = (titre.match(/[\(\[][^\)\]]*[\)\]]/g) || []).map(s => s.slice(1, -1).trim());
  const nu = titre.replace(/[\(\[][^\)\]]*[\)\]]/g, ' ').trim();
  const i = Math.max(nu.lastIndexOf(' - '), nu.lastIndexOf(' – '), nu.lastIndexOf(' — '));
  if (i > 0) {
    const plat = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const avant = plat(nu.slice(0, i)), artiste = plat(t.artist);
    if (artiste && avant !== artiste) out.push(nu.slice(i + 3).trim());
  }
  return out.filter(Boolean);
}

/** @returns {string|null} acapella, karaoke, outil, instrumental, intro, extended, radio */
function typeDe(t) {
  if (!t || typeof t !== 'object') return null;
  if (t._ver !== undefined) return t._ver;
  let v = null;
  const segs = segments(t);
  for (const [nom, re] of TYPES) if (segs.some(s => re.test(s))) { v = nom; break; }
  if (!v || !OUTILS.has(v)) {
    const tags = Array.isArray(t.tags) ? t.tags : [];
    for (const g of tags) { const o = GENRES_OUTILS[genres.aplatir(g)]; if (o) { v = o; break; } }
  }
  try { Object.defineProperty(t, '_ver', { value: v, enumerable: false, writable: true }); } catch (e) {}
  return v;
}

const estOutil = t => OUTILS.has(typeDe(t));

/** Ce qu'on ecrit sur la ligne. Le titre dit souvent deja la version :
    on ne la repete que s'il risque d'etre coupe a l'ecran. */
function etiquette(t) {
  const v = typeDe(t);
  if (!v) return null;
  return OUTILS.has(v) || String(t.title || '').length > 26 ? ETIQUETTES[v] : null;
}

const RANG = {
  longue: { intro: 3, extended: 3, radio: 0, instrumental: -2 },
  courte: { radio: 3, intro: 1, extended: 0, instrumental: -2 }
};
/**
 * Entre deux fichiers de la meme chanson, b vaut-il mieux que a pour
 * ce DJ ? D'abord ce qui est ecrit, ensuite la duree : au-dela de
 * vingt secondes d'ecart, ce ne sont plus les memes versions.
 */
function mieux(a, b, pref) {
  const R = RANG[pref];
  if (!R || estOutil(b)) return false;
  if (estOutil(a)) return true;
  const rang = t => { const v = typeDe(t); return v && R[v] != null ? R[v] : 1; };
  const d = rang(b) - rang(a);
  /* « instrumental » ne remplace jamais une version chantee */
  if (d && (rang(a) < 0 || rang(b) < 0)) return d > 0;
  const da = Number(a.duration) || 0, db = Number(b.duration) || 0;
  if (typeDe(a) === null && typeDe(b) === null || !d) {
    if (da > 60 && db > 60 && Math.abs(da - db) > 20) return pref === 'longue' ? db > da : db < da;
    return false;
  }
  return d > 0;
}

module.exports = { typeDe, estOutil, etiquette, mieux, segments, ETIQUETTES, OUTILS };
