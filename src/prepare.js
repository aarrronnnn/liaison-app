'use strict';
/* ============================================================
   Le mode preparation.

   Beaucoup de soirees se jouent sur des CDJ, sans ordinateur en
   cabine. Le widget n'y sert alors a rien : il n'y a pas d'ecran
   ou le poser. Ce qui se transporte, c'est une cle USB preparee
   la veille — et c'est justement le moment ou le DJ est seul
   devant vingt mille morceaux a se demander lesquels emporter.

   On construit donc, chez lui, le vivier qu'il aurait joue : un
   ordre mixable, cale sur la courbe du contexte, qui tient la
   duree annoncee, respecte les listes du client et evite ce qu'il
   a deja joue au meme endroit.

   Ce n'est pas un set fige. Un set fige ne survit pas au premier
   regard sur la piste. C'est un vivier ORDONNE : plus large que
   necessaire, range dans l'ordre ou il tiendrait, pour que le DJ
   pioche dedans sans reflechir a 2 h du matin.
   ============================================================ */
const { suggest, keyOf, mmss } = require('./engine');
const { estOutil } = require('./versions');

const MIN = 60;

/* La courbe visee, heure par heure, en dix points. Elle vient du
   contexte quand il en donne une, sinon d'un arc de club
   classique : on monte, on tient, on redescend. */
function courbe(pack, points) {
  points = points || 12;
  const arc = [];
  const src = pack && pack.arc && pack.arc.length >= 3 ? pack.arc : null;
  for (let i = 0; i < points; i++) {
    const x = i / (points - 1);
    if (src) {
      const p = x * (src.length - 1);
      const a = Math.floor(p), b = Math.min(src.length - 1, a + 1), f = p - a;
      arc.push(src[a] * (1 - f) + src[b] * f);
    } else {
      /* montee jusqu'aux deux tiers, plateau court, descente */
      arc.push(x < 0.66 ? 4.6 + x * 6 : 8.6 - (x - 0.66) * 7.4);
    }
  }
  return arc;
}

/**
 * Construit le vivier.
 *
 * @param {object} o
 *   o.library     bibliotheque (deja filtree si des filtres sont poses)
 *   o.dureeMin    duree annoncee de la soiree, en minutes
 *   o.pack        contexte (pays + evenement)
 *   o.dna         genres privilegies
 *   o.wanted      Set des titres voulus par le client
 *   o.banned      Set des cles interdites
 *   o.marge       combien de morceaux en plus du strict necessaire (defaut 1,6)
 *   o.eviterIds   Set des morceaux deja joues au meme endroit
 *   o.depart      morceau d'ouverture impose (facultatif)
 * @returns {{ok, duree, n, ordre, phases, note}}
 */
/* ------------------------------------------------------------
   Preparer sans figer la cabine.

   La boucle enchaine environ cent quatre-vingts appels a suggest()
   sur toute la bibliotheque : mesure a 5,3 secondes sur trente mille
   titres. Tant que c'etait synchrone, ces 5,3 secondes etaient 5,3
   secondes de widget mort, de deck non lu et de page des invites
   muette — parce que le DJ a ouvert le mode preparation entre deux
   morceaux.

   La fonction est donc asynchrone et rend la main tous les dix
   titres. Le calcul dure toujours aussi longtemps ; simplement, la
   soiree continue pendant ce temps.
   ------------------------------------------------------------ */
async function preparer(o) {
  o = o || {};
  const duree = Math.max(15, Math.round(o.dureeMin || 0));
  const library = (o.library || []).filter(t => t.bpm > 0);
  if (!duree) return { ok: false, note: 'Annonce la durée de la soirée.' };
  if (library.length < 10)
    return { ok: false, note: 'Pas assez de morceaux jouables : ' + library.length + ' seulement.' };

  const banned = o.banned || new Set();
  const wanted = o.wanted || new Set();
  const eviter = o.eviterIds || new Set();
  const dna = o.dna || {};

  /* combien de morceaux tiennent dans la soiree */
  const durees = library.map(t => t.duration).filter(x => x > 60).sort((a, b) => a - b);
  const mediane = durees.length ? durees[Math.floor(durees.length / 2)] : 250;
  /* Un morceau n'est jamais joue en entier : on entre dans son
     intro et on sort avant sa fin. Les trois quarts, mesures sur
     les plans de mix, sont une bonne approximation. */
  const parMorceau = (mediane * 0.75) / MIN;
  const cible = Math.max(4, Math.round(duree / parMorceau));
  const marge = o.marge || 1.6;
  const aPrendre = Math.min(library.length, Math.round(cible * marge));

  const arc = courbe(o.pack, cible);

  /* ---------- construction ----------
     A chaque pas, on demande au moteur ce qui s'enchaine le mieux
     depuis le morceau precedent, avec la consigne d'energie du
     moment. On ne reprend jamais un morceau deja pris. */
  const pris = new Set();
  const ordre = [];
  const jouables = library.filter(t => !banned.has(keyOf(t)));
  /* Acapellas, karaokes et boucles : pas dans un set prepare, sauf
     demande du client, ou si la bibliotheque ne contient rien d'autre. */
  const pleins = jouables.filter(t => !estOutil(t) || wanted.has(t.id));
  const dispo = pleins.length ? pleins : jouables;

  /* Le depart : ce que le DJ impose, sinon le morceau le plus
     proche du premier point de la courbe, en privilegiant ce que
     la salle reconnait — on n'ouvre pas sur un inconnu. */
  let cur = o.depart && dispo.find(t => t.id === o.depart);
  if (!cur) {
    let best = null, bs = -1;
    for (const t of dispo) {
      if (eviter.has(t.id)) continue;
      const e = t.energy == null ? 5 : t.energy;
      const s = 100 - Math.abs(e - arc[0]) * 14 + (t.pop || 40) * 0.25 + (wanted.has(t.id) ? 20 : 0);
      if (s > bs) { bs = s; best = t; }
    }
    cur = best || dispo[0];
  }
  pris.add(cur.id);
  ordre.push({ track: cur, cible: arc[0] });

  /* Construit une fois, puis entretenu : « pris » ne fait que
     grandir, donc retirer suffit — inutile de tout relire. */
  let vivier = dispo.filter(t => !pris.has(t.id));

  for (let i = 1; i < aPrendre; i++) {
    /* On souffle regulierement : le fil principal sert aussi le
       widget, la detection de deck et le serveur des invites. */
    if (i % 10 === 0) await new Promise(r => setImmediate(r));
    /* la position dans la courbe suit la progression reelle */
    const x = Math.min(1, i / Math.max(1, cible - 1));
    const idx = Math.min(arc.length - 1, Math.floor(x * (arc.length - 1)));
    const viser = arc[idx];
    const precedent = ordre[ordre.length - 1].track;
    const monte = viser - (precedent.energy == null ? 5 : precedent.energy);
    const sens = monte > 0.5 ? 'up' : monte < -0.5 ? 'down' : 'hold';

    /* ------------------------------------------------------------
       Un filtre complet sur toute la bibliotheque, a chaque tour.

       Pour cinq heures annoncees, la boucle tourne environ cent
       cinquante fois. A chaque tour, elle refiltrait les trente
       mille titres puis relancait un suggest() complet : cinq a dix
       secondes de processus principal bloque — widget mort,
       detection de deck morte, page des invites morte — parce que
       le DJ a ouvert le mode preparation entre deux morceaux.

       On retire du vivier au fur et a mesure au lieu de le
       reconstruire : le meme resultat, sans le balayage.
       ------------------------------------------------------------ */
    if (!vivier.length) break;

    /* On passe au moteur ce qui vient d'etre place : sans cette
       memoire, la preparation converge exactement comme le faisait
       la soiree en direct — quatre genres sur onze, et le meme
       artiste plusieurs fois dans la meme heure. */
    const props = suggest(precedent, vivier, {
      dna: dna, arc: sens, mode: 'crowd', wanted: wanted, limit: 8,
      recent: ordre.map(o => o.track), avancement: i / Math.max(1, aPrendre - 1)
    });
    if (!props.length) break;

    /* Parmi les huit propositions, on prend celle qui colle le
       mieux a la courbe — le moteur classe la mixabilite, la
       courbe tranche entre des candidats tous mixables. Un titre
       deja joue au meme endroit est penalise, sans etre interdit :
       une bibliotheque etroite doit quand meme donner un set. */
    /* Trois corrections sur le classement du moteur, dans l'ordre
       de ce qui compte pour une preparation :

       la courbe, parce que le moteur classe la mixabilite et que
       c'est a nous de choisir le bon niveau parmi des candidats
       tous mixables ;

       le deja-joue, penalise a 34 et non a 18 : mesure sur une
       preparation de 110 titres, 18 laissait passer cinq morceaux
       de la veille — assez pour qu'un habitue le remarque ;

       l'artiste, verifie ici en plus du moteur : sur une longue
       preparation, un nom pouvait revenir quatre fois. */
    const nomsRecents = new Set(ordre.slice(-30)
      .map(o => String(o.track.artist || '').toLowerCase().trim()).filter(Boolean));

    let choisi = null, bs = -Infinity;
    for (const p of props) {
      const e = p.track.energy == null ? 5 : p.track.energy;
      const nom = String(p.track.artist || '').toLowerCase().trim();
      const s = p.total - Math.abs(e - viser) * 9
              - (eviter.has(p.track.id) ? 34 : 0)
              - (nom && nomsRecents.has(nom) ? 30 : 0)
              + (wanted.has(p.track.id) ? 14 : 0);
      if (s > bs) { bs = s; choisi = p; }
    }
    if (!choisi) break;
    pris.add(choisi.track.id);
    /* On retire du vivier ce qu'on vient de prendre : un seul
       parcours au total, au lieu d'un par tour. */
    const ou = vivier.indexOf(choisi.track);
    if (ou >= 0) vivier.splice(ou, 1);
    ordre.push({ track: choisi.track, cible: viser, tempo: choisi.tempo, h: choisi.h,
                 transition: choisi.transition, total: choisi.total });
  }

  /* ---------- ce que ca donne ---------- */
  let cumul = 0;
  const lignes = ordre.map((x, i) => {
    const t = x.track;
    const depart = cumul;
    cumul += (t.duration > 60 ? t.duration * 0.75 : mediane * 0.75);
    return {
      n: i + 1,
      id: t.id, title: t.title, artist: t.artist, path: t.path,
      bpm: t.bpm, key: t.key, energy: t.energy, duration: t.duration || 0,
      a: mmss(depart),
      cible: Math.round(x.cible * 10) / 10,
      transition: x.transition ? x.transition.n : null,
      client: wanted.has(t.id),
      deja: eviter.has(t.id),
      /* au-dela de la duree annoncee, c'est la reserve */
      reserve: depart / MIN > duree
    };
  });

  const dansLeTemps = lignes.filter(l => !l.reserve).length;
  const clients = lignes.filter(l => l.client).length;
  const voulus = wanted.size;

  return {
    ok: true,
    duree: duree,
    n: lignes.length,
    tenus: dansLeTemps,
    reserve: lignes.length - dansLeTemps,
    ordre: lignes,
    clients: clients,
    voulus: voulus,
    note: dansLeTemps + ' morceaux pour tenir ' + duree + ' minutes, plus ' +
          (lignes.length - dansLeTemps) + ' de réserve.' +
          (voulus ? ' ' + clients + ' des ' + voulus + ' titres du client sont placés.' : '')
  };
}

/* ---------- exports ----------
   Deux formats, deux usages :

   — le M3U, que rekordbox, Serato, Traktor et VirtualDJ ouvrent
     tous les quatre. Le DJ l'importe, la playlist apparait, il
     l'exporte sur sa cle. C'est le chemin le plus court entre ce
     module et une cle USB.

   — le texte, pour le lire et le corriger avant.

   On n'ecrit pas dans la base du logiciel : elle lui appartient,
   et une ecriture ratee dans un database V2 coute une
   bibliotheque. Un fichier a cote, qu'il importe lui-meme. */
function m3u(plan) {
  if (!plan || !plan.ok) return '';
  const l = ['#EXTM3U'];
  for (const x of plan.ordre) {
    if (!x.path) continue;
    l.push('#EXTINF:' + (x.duration > 0 ? Math.round(x.duration) : -1) + ',' +
           (x.artist ? x.artist + ' - ' : '') + x.title);
    l.push(x.path);
  }
  return l.join('\n') + '\n';
}

function texte(plan, titre) {
  if (!plan || !plan.ok) return '';
  const entete = (titre || 'Préparation') + ' — ' + plan.duree + ' min';
  const l = [entete, '-'.repeat(entete.length)];
  for (const x of plan.ordre) {
    l.push(String(x.n).padStart(3) + '  ' + x.a.padStart(6) + '  ' +
      (x.artist ? x.artist + ' — ' : '') + x.title +
      '  [' + (x.key || '?') + ' · ' + x.bpm + ']' +
      (x.client ? '  (client)' : '') + (x.reserve ? '  (réserve)' : ''));
  }
  l.push('', plan.note);
  return l.join('\n') + '\n';
}

module.exports = { preparer, m3u, texte, courbe };
