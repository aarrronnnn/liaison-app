'use strict';
const passerelle = require('./passerelle');
/* ============================================================
   LA DEMO : UNE SOIREE QUI TOURNE SANS PLATINES NI BIBLIOTHEQUE.

   Au premier lancement, le widget restait cache : il attend un
   logiciel de mix. Quelqu'un qui installe Liaison un mardi sur son
   canape ne voyait donc qu'une fenetre d'accueil, et refermait sans
   avoir vu le produit une seule fois.

   Ici, le VRAI moteur (engine.js) tourne sur une petite
   bibliotheque inventee. Rien n'est joue d'avance : les notes, les
   ecarts de tempo et les points de mix sont calcules comme en
   cabine. Seuls les morceaux et les artistes n'existent pas, et le
   widget le dit pendant toute la demo.

   Ce module est pur : pas d'Electron, pas de disque, pas de reseau,
   pas d'horloge. main.js lui donne le rythme. Il ne touche NI au
   journal des sets, NI a l'apprentissage, NI aux reglages : une
   demo qui apprendrait des gouts inventes a l'app abimerait la
   premiere vraie soiree.
   ============================================================ */

/* Loin au-dessus de tout identifiant de bibliotheque reelle. */
const BASE = 900000000;
/* Secondes entre l'arrivee d'un morceau et son point de lancement :
   assez pour lire la liste, assez peu pour ne pas s'ennuyer. */
const AVANT = 13;
/* Ce qu'on laisse voir « A toi de jouer » avant d'enchainer. */
const APRES = 3;
/* La demo s'arrete d'elle-meme : un widget qui tourne en rond tout
   l'apres-midi n'explique plus rien. */
const MORCEAUX = 9;

/* titre, artiste, cle, bpm, energie, genre, annee, intro (mesures), duree (s) */
const TITRES = [
  ['Fin de Service', 'Camille Ozanne', '11A', 119.0, 6, 'Disco', 2019, 16, 324],
  ['Rue Basse', 'Sacha Vidal', '11A', 119.2, 7, 'Nu Disco', 2021, 16, 318],
  ['Le Quai', 'Elsa Brémond', '12A', 118.5, 7, 'Disco', 2018, 8, 302],
  ['Sans Titre', 'Marius Kerf', '11B', 120.1, 8, 'House', 2022, 32, 341],
  ['Passage Nord', 'Théo Vasseur', '10A', 121.4, 8, 'House', 2020, 16, 296],
  ['Salle Basse', 'Ivan Roche', '12B', 117.8, 5, 'Nu Disco', 2017, 8, 355],
  ['Nuit Sèche', 'Rémi Coquand', '4A', 126.0, 9, 'Tech House', 2023, 16, 288],
  ['Vitrine', 'Aurel Manceau', '2A', 123.2, 7, 'House', 2021, 32, 311],
  ['Terrasse Sud', 'Lina Morvan', '10A', 120.4, 7, 'Nu Disco', 2022, 16, 307],
  ['Dernier Métro', 'Naël Ferrand', '9A', 121.8, 8, 'House', 2023, 16, 299],
  ['Porte Bleue', 'Ondine Lacaze', '10B', 121.0, 8, 'House', 2019, 16, 315],
  ['Verre Fumé', 'Basile Tournier', '9A', 122.6, 8, 'House', 2020, 32, 333],
  ['Après la Pluie', 'Mila Castan', '8A', 122.9, 7, 'House', 2018, 16, 322],
  ['Cour Intérieure', 'Joris Delmas', '9B', 123.0, 8, 'Tech House', 2022, 16, 291],
  ['Grand Angle', 'Salomé Perrin', '8A', 123.8, 9, 'Tech House', 2023, 16, 304],
  ['Néon Froid', 'Hugo Sabatier', '8B', 124.2, 9, 'Tech House', 2021, 16, 286],
  ['Ligne Douze', 'Inès Valade', '7A', 124.6, 8, 'Tech House', 2020, 32, 337],
  ['Contre-jour', 'Tristan Aubry', '7A', 125.1, 9, 'Tech House', 2022, 16, 298],
  ['Le Vestiaire', 'Clara Meunier', '6A', 125.6, 8, 'Tech House', 2019, 16, 309],
  ['Point du Jour', 'Yanis Rocher', '5A', 126.2, 9, 'Tech House', 2023, 16, 294],
  ['Cassette B', 'Romane Guérin', '12A', 116.9, 6, 'Disco', 1981, 8, 276],
  ['Minuit Moins Dix', 'Orchestre du Port', '1A', 117.4, 7, 'Disco', 1979, 8, 268],
  ['Double Fond', 'Achille Renoir', '10A', 122.2, 8, 'House', 2021, 16, 319],
  ['Bras de Mer', 'Noé Salvetat', '6B', 124.9, 8, 'House', 2018, 16, 326]
];

/* La meme forme que structure.js : mixPlan() n'y voit pas de
   difference. Les reperes sont poses sur la grille du morceau. */
function structureDe(bpm, intro, duree) {
  const beat = 60 / bpm, bar = beat * 4, r = x => Math.round(x * 100) / 100;
  const outro = 16, pret = intro * bar, sort = duree - outro * bar;
  return {
    ok: true, duration: duree, bpm: bpm, beatSec: r(beat), barSec: r(bar), phraseSec: r(beat * 32),
    firstBeat: 0, inPoint: 0, readyAt: r(pret), outPoint: r(sort), lastCall: r(duree - beat * 32),
    introSec: r(pret), outroSec: r(duree - sort), introBars: intro, outroBars: outro,
    breaks: [{ start: r(duree * 0.46), end: r(duree * 0.46 + 16 * bar) }],
    curve: new Array(48).fill(0.5)
  };
}

function bibliotheque() {
  return TITRES.map((x, i) => ({
    id: BASE + i, title: x[0], artist: x[1], key: x[2], bpm: x[3], energy: x[4],
    genre: x[5], tags: [x[5]], year: x[6], duration: x[8], path: '',
    analyzed: true, timbre: [0.3 + x[4] * 0.04, 0.5, 0.45], bpmSource: 'demo', keySource: 'demo'
  }));
}

function creer(engine) {
  const biblio = bibliotheque();
  const structures = new Map(biblio.map((t, i) => [t.id, structureDe(t.bpm, TITRES[i][7], TITRES[i][8])]));
  let cote = [];
  let courant = biblio[0], joues = [courant.id], arc = 'up', serie = 0, propositions = [], gestes = 0;

  const plan = t => engine.mixPlan(courant, t, structures.get(courant.id), structures.get(t.id));
  const trouver = id => biblio.find(t => t.id === id) || null;

  function suggestions(limite) {
    const vivier = biblio.filter(t => t.id !== courant.id && !joues.includes(t.id));
    const bruts = engine.suggest(courant, vivier, {
      dna: { House: 1, Disco: 0.8 }, arc: arc, mode: 'crowd', limit: Math.max(1, Math.min(5, limite || 4))
    });
    propositions = bruts.map(r => r.track.id);
    return bruts.map(r => ({
      id: r.track.id, title: r.track.title, artist: r.track.artist, key: r.track.key, bpm: r.track.bpm,
      energy: r.track.energy, path: '', total: r.total, transition: r.transition.n, why: r.transition.d,
      bpmSur: true, keySure: true, horsFenetre: !!r.horsFenetre, horsRepertoire: null,
      delta: Math.round((r.tempo.delta / courant.bpm) * 1000) / 10,
      trend: 0, h: Math.round(r.h), tempoS: Math.round(r.tempo.s), crowd: r.crowd, timbre: Math.round(r.timbreScore),
      plan: plan(r.track), introBars: structures.get(r.track.id).introBars,
      client: false, cloture: false, bulle: null, horsBulle: false, relance: false, deja: null
    }));
  }

  /* Le premier de la liste donne le rendez-vous : on fait demarrer
     le morceau AVANT secondes avant son point de lancement, et le
     compte a rebours du widget est un vrai compte a rebours. */
  function depart() {
    const s = suggestions(1)[0];
    return s && s.plan && s.plan.ok ? Math.max(0, s.plan.start - AVANT) : 0;
  }
  let debut = depart();

  return {
    /** @param {number} passe secondes ecoulees depuis l'arrivee du morceau */
    now: passe => ({
      id: courant.id, title: courant.title, artist: courant.artist, key: courant.key, bpm: courant.bpm,
      energy: courant.energy, how: 'demo', mesure: true, horsBiblio: false, sansFichier: false,
      ecoule: debut + (passe || 0), structure: structures.get(courant.id)
    }),
    suggestions,
    structure: id => structures.get(id) || null,
    /* Les titres de cote : le vrai moteur dit lequel se cale. */
    cote() {
      cote = cote.filter(id => id !== courant.id);
      const pistes = cote.map(trouver).filter(Boolean);
      const notes = new Map(engine.suggest(courant, pistes, { dna: { House: 1 }, arc: 'hold', limit: 12 }).map(r => [r.track.id, r]));
      const l = pistes.map(t => { const r = notes.get(t.id); return { id: t.id, title: t.title, artist: t.artist, key: t.key, bpm: t.bpm, total: r ? r.total : 0, cale: !!(r && !r.horsFenetre && r.total >= 60) }; })
        .sort((a, b) => (b.cale ? 1 : 0) - (a.cale ? 1 : 0) || b.total - a.total);
      for (const x of l) {
        if (x.cale) continue;
        const v = passerelle.trouver(courant, trouver(x.id), biblio, { dna: { House: 1 }, exclus: new Set(joues) });
        if (v) { x.via = { id: v.track.id, title: v.track.title, artist: v.track.artist, key: v.track.key }; break; }
      }
      return l;
    },
    basculerCote(id) {
      if (!trouver(id)) return { ok: false };
      const y = cote.includes(id);
      cote = y ? cote.filter(x => x !== id) : cote.concat(id);
      return { ok: true, dedans: !y };
    },
    secours() {
      const vivier = biblio.filter(t => t.id !== courant.id && !joues.includes(t.id));
      return engine.rescue(courant, vivier, { dna: { House: 1 }, structures: structures, limit: 3 }).map(r => ({
        id: r.track.id, title: r.track.title, artist: r.track.artist, key: r.track.key, bpm: r.track.bpm,
        energy: r.track.energy, path: '', total: r.total, why: r.why, introBars: r.introBars, client: false,
        transition: r.transition.n, bpmSur: true, keySure: true, bulle: null, horsBulle: false,
        delta: Math.round((r.tempo.delta / courant.bpm) * 1000) / 10, plan: plan(r.track), deja: null
      }));
    },
    pente(a) { arc = ['up', 'hold', 'down'].includes(a) ? a : 'up'; },
    /** Lance un titre. @returns {null|{pris:boolean,rang:number,serie:number,ceSoir:number}} */
    charger(id, parLeDJ) {
      const t = trouver(id);
      if (!t || t.id === courant.id) return null;
      const rang = propositions.indexOf(id);
      serie = rang >= 0 ? serie + 1 : 0;
      if (parLeDJ) gestes++;
      courant = t;
      if (!joues.includes(id)) joues.push(id);
      debut = depart();
      return { pris: rang >= 0, rang: rang, serie: serie, ceSoir: serie };
    },
    suivant() { const s = suggestions(1)[0]; return s ? s.id : null; },
    finie: () => joues.length >= MORCEAUX,
    vus: () => joues.length,
    gestes: () => gestes
  };
}

module.exports = { creer, bibliotheque, BASE, AVANT, APRES, MORCEAUX };
