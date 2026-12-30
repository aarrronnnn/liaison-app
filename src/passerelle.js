'use strict';
/* ============================================================
   La passerelle (1.13.0) : le titre a passer ENTRE les deux.

   Un invite demande un titre, ou le DJ en garde un de cote, et il est
   trop loin de ce qui tourne. Les autres outils proposent autour du
   titre en cours, ou autour du titre demande. Personne ne repond a la
   vraie question : par quoi je passe pour y arriver ?

   Deux enchainements valent ce que vaut le plus faible des deux : on
   note donc le minimum, jamais la moyenne.

   En deux temps, parce qu'une bibliotheque fait vingt mille titres :
   un tri grossier sur le tempo et la tonalite, puis le vrai moteur
   sur les seuls titres qui restent.
   ============================================================ */
const engine = require('./engine');
const versions = require('./versions');

const MARGE = 0.03;        /* la fenetre du moteur, sauf si le DJ en a une autre */
const RETENUS = 24;
const NOTE_MIN = 60;       /* la meme barre que « se cale maintenant » */

/** @returns {{track:object, total:number}|null} */
function trouver(cur, cible, library, opt) {
  opt = opt || {};
  if (!cur || !cible || cur.id === cible.id) return null;
  /* Sans tempo d'un cote ou de l'autre, on ne promet pas de passage. */
  if (!engine.tempoOk(cur.bpm) || !engine.tempoOk(cible.bpm)) return null;
  const marge = typeof opt.marge === 'number' && isFinite(opt.marge) ? Math.max(0.01, Math.min(0.12, opt.marge)) : MARGE;
  const max = marge * 100;
  const non = id => !!(opt.exclus && opt.exclus.has(id));
  const chCur = engine.chansonDe(cur), chCible = engine.chansonDe(cible);

  const gros = [];
  for (const t of Array.isArray(library) ? library : []) {
    if (!t || t.id === cur.id || t.id === cible.id || t.disparu || t.offline || !engine.tempoOk(t.bpm)) continue;
    const a = engine.tempoScore(cur.bpm, t.bpm, false);
    if (!(a.pct <= max)) continue;
    const b = engine.tempoScore(t.bpm, cible.bpm, false);
    if (!(b.pct <= max)) continue;
    if (non(t.id) || (opt.interdits && opt.interdits.has(engine.keyOf(t))) || versions.estOutil(t)) continue;
    const ch = engine.chansonDe(t);
    if (ch && (ch === chCur || ch === chCible)) continue;
    const note = Math.min(a.s, b.s) + Math.min(engine.harmScore(cur.key, t.key), engine.harmScore(t.key, cible.key));
    gros.push({ t: t, note: note });
  }
  if (!gros.length) return null;
  gros.sort((x, y) => y.note - x.note);
  const vivier = gros.slice(0, RETENUS).map(x => x.t);

  const dna = opt.dna || {}, structures = opt.structures;
  let mieux = null;
  for (const r of engine.suggest(cur, vivier, { dna: dna, arc: 'hold', limit: RETENUS, structures: structures, marge: marge })) {
    if (r.horsFenetre || r.total < NOTE_MIN || (mieux && r.total <= mieux.total)) continue;
    const s = engine.suggest(r.track, [cible], { dna: dna, arc: 'hold', limit: 1, structures: structures, marge: marge })[0];
    if (!s || s.horsFenetre || s.total < NOTE_MIN) continue;
    const total = Math.min(r.total, s.total);
    if (!mieux || total > mieux.total) mieux = { track: r.track, total: total };
  }
  return mieux;
}

module.exports = { trouver, NOTE_MIN };
