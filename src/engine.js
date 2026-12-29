'use strict';
/* ============================================================
   Liaison — moteur d'enchaînement.
   Aucune dépendance : partagé entre le process principal et l'UI.
   ============================================================ */

const genres = require('./genres');
const repertoire = require('./repertoire');
/* En dessous de cette note, le morceau n'appartient pas au
   repertoire du DJ et passe en fin de liste. Declare ici, au niveau
   du module : place plus bas dans suggest(), il tombait dans la zone
   morte du const et jetait des le premier candidat note. */
const RELEGUE = 40;
const bulle = require('./bulle');
const epoque = require('./epoque');
const affinites = require('./affinites');
const plancher = require('./plancher');
const parente = require('./parente');
const versions = require('./versions');

const camelot = k => ({ n: parseInt(k, 10), l: String(k).trim().slice(-1).toUpperCase() });

/* ------------------------------------------------------------
   LES NOMBRES QUI N'EN SONT PAS.

   Banc de robustesse, 27 septembre 2026. Un seul morceau dont
   l'analyse a rendu une energie NaN — un fichier de silence
   numerique suffit, la moyenne d'un tableau vide vaut NaN — et la
   note de TOUS les candidats devenait NaN des qu'il etait le
   morceau en cours : energyScore, puis plancher.js, puis le total.
   Le widget affichait « NaN » sur chaque ligne.

   Et le pire ne se voyait pas : quand c'est un CANDIDAT qui porte
   le NaN, sa note NaN entre dans le tri. Un comparateur qui rend NaN
   n'ordonne plus rien — la tete de liste dependait alors de l'ordre
   des fichiers dans la bibliotheque, pas des notes.

   Meme chose pour Infinity dans un tempo (division par l'infini :
   pct NaN), une notoriete ecrite en texte, un timbre a deux cases.
   Ces deux petites fonctions disent ce qu'est un nombre utilisable ;
   tout ce qui n'en est pas un est traite comme une mesure ABSENTE,
   avec les regles d'absence qui existent deja dans ce fichier.
   ------------------------------------------------------------ */
/** Un tempo exploitable : positif et fini. « 128 » en texte passe. */
const tempoOk = v => v > 0 && v < Infinity;
/** Un nombre fini, ou la valeur par defaut. « 7 » en texte passe. */
function nombre(v, defaut) {
  const n = typeof v === 'number' ? v
          : (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN;
  return isFinite(n) ? n : defaut;
}
/** La notoriete, 40 quand elle manque — comme partout ailleurs. */
const popDe = t => nombre(t && t.pop, 40);
/** Un timbre utilisable : trois nombres finis. */
const timbreOk = v => Array.isArray(v) && v.length >= 3 &&
  isFinite(v[0]) && isFinite(v[1]) && isFinite(v[2]) &&
  typeof v[0] === 'number' && typeof v[1] === 'number' && typeof v[2] === 'number';

/** Une cle Camelot lisible : 1 a 12, A ou B. */
function cleOk(k) {
  if (!k) return false;
  const c = camelot(k);
  return c.n >= 1 && c.n <= 12 && (c.l === 'A' || c.l === 'B');
}

function harmScore(a, b) {
  if (!a || !b) return 50;
  /* ------------------------------------------------------------
     « 8a » et « 8A », « 08A » et « 8A » : la meme tonalite.

     La comparaison de chaines disait « differentes », puis la
     distance sur la roue valait zero — cas qu'aucune branche ne
     prevoyait. On tombait dans le dernier recours : 60 sur 100 pour
     deux morceaux dans la MEME tonalite. Et une cle hors de la roue
     (« 13A », un tag abime) recevait une distance inventee au lieu
     de la note neutre qu'on donne a toute cle illisible.
     ------------------------------------------------------------ */
  if (!cleOk(a) || !cleOk(b)) return 50;
  if (a === b) return 100;
  const A = camelot(a), B = camelot(b);
  if (A.n === B.n && A.l === B.l) return 100;
  const d = Math.min((A.n - B.n + 12) % 12, (B.n - A.n + 12) % 12);
  if (A.l === B.l && d === 1) return 93;
  if (A.n === B.n && A.l !== B.l) return 89;
  if (A.l === B.l && d === 2) return 72;
  if (A.l !== B.l && d === 1) return 64;
  if (A.l === B.l && d === 3) return 52;
  return Math.max(18, 60 - d * 8);
}

/* ------------------------------------------------------------
   Le piege du double tempo.

   « Apres Les Sardines, il me propose Charles Aznavour. »

   Les Sardines tournent a 130. La Boheme a 65. Le moteur essayait
   les rapports 1, 2 et 0,5 — et 65 x 2 = 130, exactement. Il
   rendait donc 100 sur 100, la note parfaite, a l'enchainement le
   plus violent de la soiree.

   Ce rapport n'est pas une erreur : en house, en drum and bass, en
   hip hop, compter le double ou la moitie est la maniere normale
   d'entendre le morceau, et un 87 derriere un 174 se cale vraiment.
   Mais un slow de 65 n'est pas une fete de 130 comptee autrement :
   c'est un slow.

   Le rapport reste donc ouvert la ou il veut dire quelque chose, et
   se ferme ailleurs. Quand la famille est inconnue, on laisse
   ouvert : on ne punit jamais un tag manquant (c'est exactement ce
   defaut qui vidait deja les listes ailleurs dans ce fichier).
   ------------------------------------------------------------ */
const FAM_DOUBLE = new Set([
  'house', 'tech house', 'techno', 'trance', 'edm', 'drum and bass',
  'garage', 'french touch', 'afro', 'dancehall', 'reggaeton', 'drill',
  'hip hop', 'rap fr', 'rnb', 'zouk', 'ambient', 'disco'
]);

/** La famille dominante reconnue d'un morceau, ou null. */
function famDominante(t) {
  let f = null, sur = 0;
  for (const [nom, s] of genres.famillesDe(t)) if (s > sur) { sur = s; f = nom; }
  return f;
}

/**
 * Le rapport double / moitie a-t-il un sens entre ces deux morceaux ?
 * Inconnu = oui : on ne ferme jamais une porte sur un tag absent.
 */
function doubleAdmis(a, b) {
  const fa = famDominante(a), fb = famDominante(b);
  if (fa && !FAM_DOUBLE.has(fa)) return false;
  if (fb && !FAM_DOUBLE.has(fb)) return false;
  return true;
}

/* ============================================================
   LE BAREME DE TEMPO, RECALIBRE SUR LA PLATINE.

   « Quand on mixe un son a 128 il faut qu'on soit autour de ce
     BPM pour pouvoir bien mixer deux musiques ensemble. »

   L'ancien bareme repondait 76 sur 100 a 3 % d'ecart et 37 a
   6 % — a 128 BPM, 37 points pour un morceau a 120. Sur l'axe le
   plus lourd du moteur, ca laissait un titre injouable finir
   troisieme des qu'il gagnait ailleurs. Le DJ, lui, ne peut pas
   caler ca : au-dela de trois ou quatre pour cent le pitch
   s'entend, et au-dela de six on ne mixe plus, on coupe.

   Le nouveau bareme colle a la plage de pitch d'une platine :
   100 dans le demi-pour-cent, encore 85 a 1,5 %, 60 a 3 %, et une
   chute nette ensuite. A 6 % on est a 6 sur 100 : le morceau
   existe encore dans la liste, il n'y gagne plus rien.

   Le demi et le double ne sont plus admis par defaut. Ils sont
   musicalement vrais, mais ils font remonter un morceau a 64 BPM
   dans une liste calee sur 128, et en cabine ca se lit comme une
   erreur. doubleOk doit maintenant etre demande explicitement.
   ============================================================ */
function tempoScore(a, b, doubleOk) {
  /* Un tempo absent ou infini ne se compare pas : sans ce garde,
     |b - Infinity| / Infinity rendait NaN, et la note avec. */
  if (!tempoOk(a) || !tempoOk(b)) return { s: 50, pct: null, ratio: 1, delta: 0, muet: true };
  a = Number(a); b = Number(b);
  const rapports = doubleOk === true ? [1, 2, 0.5] : [1];
  let best = Infinity, ratio = 1;
  for (const r of rapports) {
    const d = Math.abs(b * r - a);
    if (d < best) { best = d; ratio = r; }
  }
  const pct = (best / a) * 100;
  let s;
  if (pct <= 0.5) s = 100;
  else if (pct <= 1.5) s = 100 - (pct - 0.5) * 15;
  else if (pct <= 3) s = 85 - (pct - 1.5) * 16.7;
  else if (pct <= 6) s = 60 - (pct - 3) * 18;
  else s = Math.max(2, 6 - (pct - 6) * 0.5);
  return { s, pct, ratio, delta: b * ratio - a };
}

/* ------------------------------------------------------------
   Le pas d'energie : de combien on monte, quand on monte.

   Ces trois nombres etaient ecrits en dur. Ils disent qu'un DJ qui
   monte cherche systematiquement +1,4 point d'energie au morceau
   suivant, qu'il redescend de 1,6, et qu'il derive de +0,2 quand
   il tient. C'est une moyenne inventee, la meme pour un DJ de
   mariage et un DJ de techno.

   Or gout.js MESURE deja ce pas — « sautEnergie », moyenne
   glissante de la variation reelle — et l'affiche meme au DJ dans
   son resume (« Ta pente »). Il ne le donnait simplement jamais au
   moteur. Encore un chiffre appris, montre, et jamais applique.
   ------------------------------------------------------------ */
const PAS = { up: 1.4, down: -1.6, hold: 0.2 };
const RAIDEUR = 16;

const energyScore = (cur, e, arc, pas) => {
  const p = pas || PAS;
  /* Chaque pas est verifie a part : un pas appris NaN (gout.json
     nourri d'une energie NaN) rendait NaN a la note de CHAQUE
     candidat, pour toute la soiree. Un pas illisible reprend le
     repere d'origine ; une energie illisible vaut « on ne sait pas ». */
  const pas1 = arc === 'up' ? nombre(p.up, PAS.up) : arc === 'down' ? nombre(p.down, PAS.down) : nombre(p.hold, PAS.hold);
  const c = nombre(cur, null), x = nombre(e, null);
  if (c == null || x == null) return 50;
  const cible = c + pas1;
  return Math.max(4, 100 - Math.abs(x - cible) * RAIDEUR);
};

/* Ce que vaut un morceau qu'on n'a pas encore ecoute.

   Volontairement bas, et pas neutre : sur ces deux axes, ne pas
   savoir doit couter. Un titre non mesure ne doit sortir que s'il
   n'y a rien de mieux — jamais devant un titre mesure qui colle.
   EN_NEUTRE, lui, sert quand le morceau EN COURS n'est pas mesure :
   la comparaison ne veut alors rien dire pour personne, on met tout
   le monde a la meme valeur au lieu de tirer au sort. */
const EN_INCONNU = 38;
const TI_INCONNU = 34;
const EN_NEUTRE  = 55;

const timbreScore = (a, b) => {
  /* Un timbre a deux cases, ou avec un NaN, compte comme absent. */
  if (!timbreOk(a) || !timbreOk(b)) return 60;
  return Math.max(10, 100 - Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 11);
};

/* ------------------------------------------------------------
   La note de salle.

   Elle compare les genres du morceau a ceux que le contexte
   privilegie. C'etait une egalite de chaines : « Chanson
   francaise » ne touchait pas « variete », et un mariage francais
   ecartait donc la chanson francaise — mesure a 7 sur 100 alors
   que le pack la porte a 80. Le rapprochement passe maintenant
   par les familles de genres.

   L'ADN etendu est calcule une fois par appel a suggest(), pas
   par morceau : sur trente mille titres, la difference se compte
   en dizaines de millisecondes.
   ------------------------------------------------------------ */
function crowdScore(track, dna, dnaPret) {
  const D = dnaPret || genres.dnaEtendu(dna);
  const P = D.poids, max = D.max;
  let hit = 0;
  for (const [f, sur] of genres.famillesDe(track)) {
    const v = P.get(f);
    if (v != null) { const eff = v * sur; if (eff > hit) hit = eff; }
  }
  /* Ecart accentue : sans ca, un genre a 70 et un genre a 90 se valent
     presque, et le contexte de soiree ne se voit pas dans la liste. */
  const rel = max ? hit / max : 0.5;
  const base = Math.pow(rel, 1.6) * 100;
  /* « || 40 » garde la lecture d'origine (une notoriete de 0 vaut 40) ;
     popDe ecarte en plus le NaN et le texte, qui rendaient NaN. */
  return Math.round(base * 0.82 + (popDe(track) || 40) * 0.18);
}

function transitionOf(cur, nx, tp, h) {
  if (tp.ratio !== 1)
    return { n: 'Bascule tempo x' + (tp.ratio === 2 ? '2' : '0,5'), d: 'Double ou moitié tempo — la grille rythmique reste alignée.' };
  /* ------------------------------------------------------------
     Pas de calage annonce sur un tempo qu'on ne connait pas.

     Un tempo absent rend un ecart FORCE a zero (tempoScore, ou
     TEMPO_MUET quand c'est le morceau en cours qui n'en a pas). Les
     branches ci-dessous le lisaient comme un calage parfait : « Les
     tempos se calent », « Blend long — 32 temps », pour un morceau
     dont personne n'a mesure le tempo (audit du 5 octobre 2026).
     C'est la meme faute que celle des tonalites inconnues, plus bas,
     et la meme reponse : dire ce qu'on ne sait pas.
     ------------------------------------------------------------ */
  if (tp.muet || tp.pct == null) {
    if (cleOk(cur.key) && cleOk(nx.key) && h >= 89)
      return { n: 'Tempo à vérifier',
               d: 'Tonalités compatibles, mais un des deux tempos n\'est pas encore mesuré : cale au casque avant de lancer.' };
    return { n: 'Tempo inconnu',
             d: 'Un des deux tempos n\'est pas encore mesuré : écoute au casque, ou coupe net sur une fin de phrase.' };
  }
  /* ------------------------------------------------------------
     Ne pas prescrire une technique harmonique sans tonalite.

     « Il y a beaucoup de ? dans la description des sons, avec des
     infos qui sont fausses. » Capture d'ecran a l'appui : trois
     propositions, trois fois « Fondu filtre — 24 temps », et un
     « ? » a la place de la tonalite.

     Ce n'etait pas un hasard. Les quatre branches utiles ci-dessous
     dependent toutes de l'harmonie, et harmScore rend 50 des qu'une
     tonalite manque. Aucune ne pouvait donc se declencher : tout
     tombait dans le cas par defaut, identique pour tout le monde.
     Liaison annoncait « 24 temps » avec l'assurance d'une mesure,
     sur un calcul qui n'avait pas eu lieu.

     Sur une bibliotheque de mariage, rekordbox n'ecrit la tonalite
     que sur ce qu'il a analyse : c'est donc le cas NORMAL, pas le
     cas rare. Il merite sa propre reponse — un conseil vrai, et
     l'aveu de ce qu'on ne sait pas.
     ------------------------------------------------------------ */
  if (!cleOk(cur.key) || !cleOk(nx.key)) {
    const ecart = Math.abs(tp.delta);
    if (ecart > 2.2)
      return { n: 'Echo out + pitch ride',
               d: 'Écart de tempo réel, et tonalité inconnue : sortir en écho et rattraper au pitch.' };
    if (ecart < 1)
      return { n: 'Fondu au tempo',
               d: 'Les tempos se calent. Tonalité inconnue des deux côtés : écoute au casque avant de lancer, ou fais analyser tes titres dans ton logiciel.' };
    return { n: 'Fondu filtre',
             d: 'Tonalité inconnue : fondu passe-haut pour libérer les basses, sans superposer les mélodies.' };
  }
  if (h >= 93 && Math.abs(tp.delta) < 1 && (nx.out || 32) >= 32)
    return { n: 'Blend long — 32 temps', d: 'Tonalités compatibles et intro longue : superposition franche sur deux phrases.' };
  if (h >= 89 && nx.energy - cur.energy >= 2)
    return { n: 'Cut sur le drop', d: "Saut d'énergie net : couper au premier temps de la phrase plutôt que fondre." };
  if (h >= 72 && h < 93)
    return { n: 'Bass swap — 16 temps', d: 'Tonalités voisines : basculer les basses en 16 temps.' };
  if (Math.abs(tp.delta) > 2.2)
    return { n: 'Echo out + pitch ride', d: 'Écart de tempo réel : sortir en écho et rattraper au pitch.' };
  return { n: 'Fondu filtre — 24 temps', d: 'Fondu passe-haut sur la sortie pour libérer les basses.' };
}

/* Construite des milliers de fois par suggestion : on la garde
   sur le morceau plutot que de la refabriquer. */
const keyOf = t => {
  if (t._k) return t._k;
  const k = ((t.artist || '') + ' - ' + (t.title || '')).toLowerCase().replace(/\s+/g, ' ').trim();
  Object.defineProperty(t, '_k', { value: k, enumerable: false, writable: true });
  return k;
};

/* ============================================================
   LA MEME CHANSON, SOUS UN AUTRE FICHIER.

   « Il me propose le morceau que je suis en train de jouer. »

   Banc de robustesse, 27 septembre 2026. Le moteur ecartait le
   morceau en cours par son IDENTIFIANT — c'est-a-dire par son
   chemin de fichier. Or une vraie bibliotheque porte la meme
   chanson plusieurs fois : la copie rekordbox et la copie iTunes,
   la version « (Extended Mix) » achetee pour le club et la
   « (Radio Edit) » pour le mariage, le « [Clean] » d'un pool DJ.
   dedoublonner() ne replie que les copies de meme duree, et c'est
   juste : un edit n'est pas une copie. Mais pour le moteur, ces
   fichiers etaient des inconnus parfaits — meme tempo, meme
   tonalite, meme genre, meme artiste — et ils prenaient les
   PREMIERES places, derriere eux-memes.

   Trois autres fuites avaient la meme cause :
     — deux copies d'une meme chanson occupaient deux lignes sur
       cinq ;
     — un titre joue il y a dix minutes revenait sans penalite ni
       pastille par son autre fichier ;
     — un titre interdit par le client (« surtout pas celle-la »)
       revenait par sa version radio.

   L'identite d'une chanson, c'est donc l'artiste et le titre, une
   fois retires ce qui ne designe qu'une VERSION : extended, radio,
   original, club, clean, dirty, instrumental, remaster, intro, et
   le featuring. Un remix nomme — « (Purple Disco Machine Remix) » —
   reste un autre morceau : c'est une autre oeuvre, que le DJ peut
   vouloir enchainer.

   La mise a plat garde toutes les ecritures. La premiere version
   s'appuyait sur normalize(), qui ne garde que a-z : deux titres
   cyrilliques du meme artiste devenaient identiques, et l'un
   aurait efface l'autre. Sans artiste ou sans titre, on ne sait pas
   dire « c'est la meme » : pas d'identite, rien n'est ecarte.
   ============================================================ */
const MOTS_VERSION = 'original|extended|radio|club|clean|dirty|explicit|edit|mix|version|instrumental|' +
                     'remaster(?:ed)?|\\d{4}\\s*remaster(?:ed)?|intro|outro|short|quick\\s*hit|album|single|mono|stereo';
const VERSION_ENTRE = new RegExp('[\\(\\[]\\s*(?:' + MOTS_VERSION + '|a\\s?cap+ell?a|acap|karaok[eé]|dj\\s?(?:tool|intro|edit)|feat\\.?|ft\\.?|featuring)\\b[^\\)\\]]*[\\)\\]]', 'gi');
const VERSION_TIRET = new RegExp('\\s[-–—]\\s*(?:' + MOTS_VERSION + ')\\b.*$', 'i');
function aPlatUnicode(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
function chansonDe(t) {
  if (!t || typeof t !== 'object') return '';
  if (t._ch !== undefined) return t._ch;
  const titre = aPlatUnicode(String(t.title || '').replace(VERSION_ENTRE, ' ').replace(VERSION_TIRET, ''));
  const artiste = aPlatUnicode(String(t.artist || '').replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/i, ''));
  const k = titre && artiste ? artiste + '|' + titre : '';
  try { Object.defineProperty(t, '_ch', { value: k, enumerable: false, writable: true }); } catch (e) {}
  return k;
}
/** Deux morceaux sont-ils la meme chanson ? Sans identite : non. */
function memeChanson(a, b) {
  const x = chansonDe(a);
  return !!x && x === chansonDe(b);
}

/* ------------------------------------------------------------
   La memoire de la derniere heure.

   Un moteur qui ne note que la compatibilite converge : il trouve
   une poche de tempo et de genre ou tout s'enchaine bien, et il
   n'en sort plus. Mesure sur une soiree de cinq heures et trente
   mille morceaux : quatre genres sur onze joues, dont 47 % de
   tech house, et un meme artiste huit fois. Techniquement
   parfait, humainement insupportable.

   On donne donc au moteur ce qu'un DJ a naturellement : le
   souvenir de ce qu'il vient de passer. Ce n'est pas un interdit,
   c'est une penalite — si un morceau est le bon malgre tout, il
   remonte quand meme.
   ------------------------------------------------------------ */
function memoireDe(recent) {
  const M = { artistes: new Map(), familles: new Map(), titres: new Map(), chansons: new Map(), n: 0 };
  /* L'historique vient d'un fichier JSON sur le disque du DJ : on ne
     garde que des entrees qui sont des objets. Un nombre ou un texte
     egare faisait jeter genres.famillesDe (defineProperty sur un
     non-objet), et avec lui toute la liste de suggestions. */
  if (!recent || !recent.length || typeof recent === 'string') return M;
  recent = Array.from(recent).filter(x => x && typeof x === 'object');
  if (!recent.length) return M;
  /* ------------------------------------------------------------
     Le meme morceau, deux fois dans la nuit.

     Mesure sur une soiree simulee de 120 enchainements : 82 titres
     distincts. Trente-huit repetitions — et en mode bulle, ou le
     vivier est volontairement etroit, 49 distincts seulement. Un
     tube repasse a une heure d'intervalle, et c'est la salle qui
     le remarque avant le DJ.

     Le moteur n'avait aucune notion du « deja joue ce soir » : il
     se souvenait des artistes et des genres, pas des morceaux. Le
     widget, lui, affichait bien une pastille DEJA PASSE — on
     signalait le probleme au lieu de l'eviter.

     C'est une penalite, pas un interdit, conformement au reste de
     cette memoire : sur une petite bibliotheque, un morceau deja
     passe vaut mieux qu'une liste vide, et il ressort alors avec
     sa pastille. Mais il ne ressort que la.
     ------------------------------------------------------------ */
  for (let i = 0; i < recent.length; i++) {
    const id = recent[i] && recent[i].id;
    const rang = recent.length - 1 - i;
    /* Et la chanson, pour que son autre fichier soit « deja passe »
       lui aussi — voir chansonDe(). */
    const ch = chansonDe(recent[i]);
    if (ch && (!M.chansons.has(ch) || M.chansons.get(ch) > rang)) M.chansons.set(ch, rang);
    if (id == null) continue;
    if (!M.titres.has(id) || M.titres.get(id) > rang) M.titres.set(id, rang);
  }
  /* Deux fenetres differentes, parce que les deux problemes n'ont
     pas la meme echelle. Un genre sature s'entend sur une demi-heure
     — vingt-quatre titres. Un artiste qui revient s'entend sur toute
     la soiree : mesure sur cinq heures, une fenetre de vingt-quatre
     laissait passer le meme nom six fois. On garde donc quarante-huit
     titres pour les artistes, et vingt-quatre pour les genres. */
  const pourGenres = recent.slice(-24);
  const derniers = recent.slice(-48);
  M.n = pourGenres.length;
  for (const t of pourGenres) {
    if (!t) continue;
    for (const [f] of genres.famillesDe(t)) M.familles.set(f, (M.familles.get(f) || 0) + 1);
  }
  derniers.forEach((t, i) => {
    if (!t) return;
    /* le plus recent pese le plus : rang 0 = le dernier joue */
    const rang = derniers.length - 1 - i;
    const a = String(t.artist || '').toLowerCase().trim();
    if (a && (!M.artistes.has(a) || M.artistes.get(a) > rang)) M.artistes.set(a, rang);
  });
  return M;
}

/** Ce que la memoire retire a un candidat. Toujours negatif ou nul.
 *
 *  @param {boolean} sansFamille  ne pas penaliser le genre sature.
 *    En mode bulle, rester dans la meme famille N'EST PAS un defaut :
 *    c'est la demande. Sans cette exception, les deux mecaniques se
 *    combattaient — la bulle poussait la variete francaise en avant,
 *    la memoire la faisait redescendre des le quatrieme titre, et le
 *    mode se defaisait tout seul au bout d'un quart d'heure.
 *    La penalite d'ARTISTE, elle, reste : une soiree annees 80 n'est
 *    pas une soiree Michael Jackson.
 */
function penaliteVariete(t, M, opt) {
  if (!M || !M.n) return 0;
  /* Compatibilite : l'ancien troisieme argument etait un booleen. */
  const o = (opt === true) ? { sansFamille: true } : (opt || {});
  const sansFamille = !!o.sansFamille;
  let p = 0;

  /* Deja joue ce soir. Le sauvetage fait exception, et c'est
     delibere : quand la piste se vide, le titre qui a marche il y a
     une heure est justement le bon. */
  if (!o.rejeu && ((M.titres && M.titres.size) || (M.chansons && M.chansons.size))) {
    /* Par le fichier, ou par la chanson sous un autre fichier : le
       plus recent des deux fait foi. */
    const r1 = M.titres ? M.titres.get(t.id) : undefined;
    const r2 = M.chansons && M.chansons.size ? M.chansons.get(chansonDe(t)) : undefined;
    const r = r1 == null ? r2 : r2 == null ? r1 : Math.min(r1, r2);
    /* La penalite s'estompe comme les autres. Un morceau passe il y a
       vingt minutes ne doit pas revenir ; le meme, joue a 21 h, peut
       reparaitre a 3 h du matin devant une salle a moitie renouvelee.
       Sans cette pente, une petite selection a theme se vidait
       d'elle-meme au fil de la nuit. */
    if (r != null) p -= r <= 40 ? 58 : r <= 120 ? 46 : 34;
  }

  /* Meme artiste. Deux fois de suite est une faute ; trois titres
     plus loin, c'est encore trop tot ; au-dela de douze, on oublie. */
  const a = String(t.artist || '').toLowerCase().trim();
  if (a) {
    const rang = M.artistes.get(a);
    if (rang != null) p -= rang <= 2 ? 46 : rang <= 6 ? 32 : rang <= 14 ? 20 : rang <= 28 ? 11 : 5;
  }

  /* Genre sature. On ne penalise pas un genre parce qu'il revient,
     mais parce qu'il occupe TOUTE la place : au-dela d'un tiers des
     vingt-quatre derniers, chaque point de plus coute. */
  let part = 0;
  if (sansFamille) return p;
  for (const [f] of genres.famillesDe(t)) {
    const n = M.familles.get(f) || 0;
    if (n / M.n > part) part = n / M.n;
  }
  /* Seuil, pente et plafond mesures, pas choisis : sur cinq soirees
     simulees de 85 morceaux, 0,34/62/22 donnait 4,4 genres et un
     genre dominant a 34 % ; 0,22/170/40 donne 7 genres et 26 %,
     sans rien perdre en tempo (0,47 % median) ni en harmonie (97). */
  if (part > 0.22) p -= Math.min(40, (part - 0.22) * 170);

  return p;
}

/* ------------------------------------------------------------
   Le crible de tempo.

   Noter trente mille morceaux prend cent millisecondes, et le
   moteur est rappele a chaque changement de titre. Or un morceau
   dont le tempo s'ecarte de plus de 12 % n'a aucune chance
   d'entrer dans les cinq premiers : meme parfait partout ailleurs,
   sa note de tempo tombe sous 10 sur 100 et le total ne remonte
   pas. On les ecarte donc avant de les noter, en gardant le demi
   et le double, qui sont mixables.

   La marge est large a dessein — 12 % quand un DJ ne depasse
   jamais 6 — pour que le crible ne change jamais le classement :
   il ne fait qu'eviter du calcul inutile.
   ------------------------------------------------------------ */
/* ------------------------------------------------------------
   LE CRIBLE, ouvert a 35 % depuis le 14 septembre 2026.

   « Soprano Cosmo doit proposer Macklemore. » Verifie avec
   build/pourquoi.js : Cosmo tourne a 100, Can't Hold Us a 146,
   soit 46 % d'ecart. Le crible l'ecartait AVANT de le noter. Le
   morceau n'etait pas mal classe, il n'existait pas.

   Ce plafond a 22 % venait d'une idee juste — « au-dela ce n'est
   plus un mix, c'est une coupure » — appliquee au mauvais public.
   Un DJ de mariage COUPE en permanence : il passe d'un rap a 100
   a une pop a 146 sans y penser, parce que la salle suit l'energie
   et pas la grille. Lui interdire ces enchainements, c'est lui
   retirer son metier.

   Restait la vraie question : ouvrir le crible fait-il entrer du
   bruit ? Mesure sur une bibliotheque de mariage de 6 000 titres,
   300 enchainements, crible a 12 % contre 35 % :

     0 proposition nouvelle dans les cinq premieres.

   Aucune. Le tri s'en charge deja : depuis que le tempo est l'axe
   le plus lourd, un morceau a 40 % d'ecart tombe tout seul au bas
   de la liste. Le crible ne protegeait donc rien — il economisait
   du calcul, comme son propre commentaire le disait — et il coutait
   toutes les propositions des que la bibliotheque se clairseme.
   C'est exactement le cas d'Aaron : a 100 BPM dans son style, il
   n'avait souvent rien d'autre.

   Cout mesure : aucun. 19 ms par appel a 12 %, 14 ms a 35 % — plus
   rapide, parce que la liste se remplit sans avoir a rouvrir la
   porte aux morceaux sans tempo.
   ------------------------------------------------------------ */
/* ============================================================
   LA FENETRE, REFERMEE A 3 % LE 18 SEPTEMBRE 2026.

   Elle avait ete ouverte a 35 % pour une raison serieuse — un DJ
   de mariage coupe de 100 a 146 sans y penser — et cette raison
   reste vraie. Mais elle repondait a la question « que peut-on
   PROPOSER », et la plainte porte sur une autre : « que peut-on
   CALER ». Un DJ qui mixe deux morceaux ensemble, beatmatch et
   recouvrement compris, ne sort pas de la plage de pitch de sa
   platine.

   La fenetre par defaut est donc de 3 %. A 128 BPM, ca donne
   124,2 - 131,8 : ce qu'on cale sans que personne n'entende que le
   morceau a bouge.

   La coupure n'a pas disparu pour autant, elle est devenue un
   REPLI EXPLICITE. Quand moins de propositions que demande passent
   la fenetre, suggest() la rouvre par paliers — 3, puis 6, puis 10,
   puis sans limite — et marque « HORS FENETRE » tout ce qui entre
   par la porte elargie. Le DJ voit alors ce qu'il voyait avant,
   mais il sait en le lisant que celui-la, il devra le couper.

   Le demi et le double sortent du crible pour la meme raison que
   du bareme : ils sont vrais et illisibles.
   ============================================================ */
const FENETRE = 0.03;
/* Les paliers du repli, dans l'ordre. Le dernier — null — veut
   dire « plus de crible du tout », pour que le widget ne soit
   jamais vide quand la bibliotheque est maigre. */
const PALIERS = [0.06, 0.10, null];
/* La marge reste reglable et apprise. Le plancher a 1 % sert au DJ
   de club qui ne sort jamais de la grille ; le plafond a 12 % borne
   ce qu'une platine sait faire, pas ce qu'un DJ ose faire. */
function passeLeCrible(bpmRef, bpm, marge, doubleOk) {
  if (!tempoOk(bpm)) return false;
  if (marge === null) return true;                 /* repli ultime : plus de crible */
  if (!tempoOk(bpmRef)) return false;
  const M = (typeof marge === 'number' && isFinite(marge)) ? Math.max(0.01, Math.min(0.12, marge)) : FENETRE;
  /* Le crible suit la meme regle que la note : s'il laissait passer
     un rapport que tempoScore refuse ensuite, le candidat sortirait
     avec une note de tempo catastrophique au lieu de ne pas sortir. */
  const rapports = doubleOk === true ? [1, 2, 0.5] : [1];
  for (const r of rapports) {
    /* Le bord de la fenetre en fait partie. 128 -> 131,84, c'est 3 %
       tout rond ; en virgule flottante, 3,0000000000000027 %. Le
       morceau pile au bord etait refuse au premier passage — et, si
       le repli le repechait, affiche « dans la fenetre » quand meme,
       puisque l'etiquette tolere un centieme. On absorbe l'erreur
       d'arrondi, rien de plus. */
    if (Math.abs(bpm * r - bpmRef) / bpmRef <= M + 1e-9) return true;
  }
  return false;
}

/* ------------------------------------------------------------
   Les entrees de suggest() et rescue(), verifiees a la porte.

   Banc de robustesse, 27 septembre 2026 :
     — une bibliotheque absente, ou qui contient un trou (null au
       milieu d'un tableau : une entree de cache abimee), faisait
       jeter le moteur — plus aucune suggestion jusqu'au prochain
       import ;
     — une liste d'interdits ou de titres voulus passee en tableau
       au lieu d'un Set jetait sur « .has » ;
     — une limite negative rendait TOUTE la liste moins trois
       titres (slice(0, -3)), une limite infinie la bibliotheque
       entiere — et main.js lance un calcul de structure par ligne.
   ------------------------------------------------------------ */
function ensemble(v) {
  if (v instanceof Set) return v;
  if (v && typeof v.has === 'function') return v;
  if (Array.isArray(v)) return new Set(v);
  return new Set();
}
function borneLimite(v, defaut) {
  const n = Math.floor(nombre(v, 0));
  if (!(n >= 1)) return v != null && nombre(v, 0) < 0 ? 1 : defaut;
  return Math.min(n, 100);
}
function bibliothequeSaine(library) {
  if (!Array.isArray(library)) return [];
  /* Le cas normal ne coute qu'un parcours : on ne recopie que s'il y
     a vraiment un trou. */
  for (let i = 0; i < library.length; i++) {
    const t = library[i];
    if (!t || typeof t !== 'object') return library.filter(x => x && typeof x === 'object');
  }
  return library;
}

function suggest(cur, library, opt) {
  opt = opt || {};
  const dna = opt.dna || {};
  const arc = opt.arc || 'up';
  const mode = opt.mode || 'crowd';
  /* La bulle : un morceau d'ancrage fige, auquel tout est compare.
     Absente, rien ne change d'un iota — c'est un mode, pas un
     nouveau comportement par defaut. */
  const B = (opt.bulle && !opt.bulle.impossible) ? opt.bulle : null;
  const banned = ensemble(opt.banned);
  const trends = (opt.trends && typeof opt.trends.has === 'function' && typeof opt.trends.get === 'function') ? opt.trends : new Map();
  const wanted = ensemble(opt.wanted);     /* les titres que le client a demandes */
  const limit = borneLimite(opt.limit, 5);
  if (!cur || typeof cur !== 'object') return [];
  library = bibliothequeSaine(library);
  /* ------------------------------------------------------------
     Le morceau en cours n'a pas de tempo. Ce n'est pas une raison
     de ne rien proposer.

     J'avais mis ici « pas de tempo, on renvoie une liste vide »,
     pour eviter que tempoScore ne divise par zero. C'etait une
     rustine, et elle a produit le pire symptome possible : un DJ
     avec vingt-deux mille morceaux dans sa bibliotheque, qui
     charge un titre dont le tag de tempo manque, et a qui
     l'application repond « rien ne se cale ». Rien de plus faux,
     et rien de plus decourageant.

     Or l'absence de tempo n'empeche pas de proposer : elle empeche
     seulement de CALER. La tonalite, le genre, l'energie, la
     notoriete disent encore beaucoup. On neutralise donc l'axe du
     tempo — meme note pour tout le monde, il ne departage plus —
     et on classe sur le reste, en le disant clairement.

     Le tempo du morceau en cours finira par arriver : l'analyse de
     fond le mesure. En attendant, on aide.
     ------------------------------------------------------------ */
  const sansTempo = !tempoOk(cur.bpm);
  /* Une note de tempo constante : presente pour que le reste du
     calcul et l'affichage fonctionnent, neutre pour qu'elle ne
     classe personne. */
  const TEMPO_MUET = { s: 50, pct: null, ratio: 1, delta: 0, muet: true };
  /* ------------------------------------------------------------
     La tonalite absente — le meme piege que l'energie et le timbre,
     resté ouvert sur le plus gros poids du moteur.

     « Il y a beaucoup de ? dans la description des sons. » Sur une
     bibliotheque de mariage, la plupart des titres n'ont pas de
     tag de tonalite : rekordbox ne l'ecrit que sur ce qu'il a
     analyse. Or harmScore rendait 50 des qu'une tonalite manquait.

     Deux consequences, toutes deux mesurees :

       — l'harmonie pese 27 %, le plus lourd des axes. Un morceau
         sans tag encaissait donc 27 % de points gratuits, pendant
         qu'un morceau reellement analyse mais moins bien accorde
         tombait a 18. L'inconnu battait le connu — exactement le
         defaut corrige il y a deux versions pour l'energie et le
         timbre, laisse intact ici.

       — quand c'est le morceau EN COURS qui n'a pas de tonalite,
         l'axe rend 50 pour TOUT LE MONDE. Il ne classe plus
         personne, mais il continue de peser un quart du total :
         toutes les notes se tassent autour de 60 et le DJ voit
         « 83, 82, 81, 81 » sans pouvoir distinguer quoi que ce
         soit. On retire donc l'axe du calcul au lieu de le laisser
         ecraser l'echelle.
     ------------------------------------------------------------ */
  /* Une tonalite hors de la roue (« n/a », « Am » non converti) ne
     classe personne non plus : meme traitement que l'absence. */
  const sansTonalite = !cleOk(cur.key);
  const H_INCONNU = 42;
  /* ------------------------------------------------------------
     Les poids, et pourquoi ils ne sont plus fixes.

     Ces six coefficients disaient ce qu'un bon enchainement est :
     l'harmonie compte 0,27, le tempo 0,24, l'energie 0,15... C'est
     une moyenne. Or il n'existe pas de DJ moyen : celui qui joue
     de la house tient l'harmonie au demi-ton et ne bouge pas de
     deux BPM ; celui qui fait un mariage saute de 95 a 128 entre
     deux titres et se moque de la tonalite. Avec des poids fixes,
     Liaison proposait au second ce qui convenait au premier, et il
     n'avait aucun moyen de s'en apercevoir.

     opt.poids est un jeu de multiplicateurs appris sur ce que le
     DJ joue REELLEMENT — voir gout.js. Absent, tout vaut 1 et le
     comportement est exactement celui d'avant.
     ------------------------------------------------------------ */
  const P = opt.poids || {};
  /* L'echelle de variete apprise arrive en opt.variete (main.js) ;
     on ne lisait que opt.poids.variete, qui n'existe pas — le gout
     appris du DJ sur la repetition d'artistes n'etait jamais applique.
     isFinite : typeof NaN === 'number'. */
  const vBrut = Number.isFinite(opt.variete) ? opt.variete : (Number.isFinite(P.variete) ? P.variete : 1);
  const ECHELLE_VARIETE = Math.max(0.25, Math.min(1.6, Number(vBrut)));
  const m = (k) => { const v = P[k]; return (typeof v === 'number' && isFinite(v)) ? Math.max(0.5, Math.min(1.8, v)) : 1; };
  /* ------------------------------------------------------------
     L'ORDRE DES CRITERES, tel que les DJ le demandent.

     « BPM en numero 1, puis le style, et enfin la roue de Camelot. »
     Retour collectif du 14 septembre 2026, et il corrige une erreur
     de depart : l'harmonie pesait 0,27, le plus lourd de tous les
     axes, devant le tempo a 0,24 et la parente a 0,22.

     C'etait le classement d'un ingenieur, pas celui d'une cabine.
     Deux morceaux qui ne se calent pas ne s'enchainent pas, quelle
     que soit leur tonalite : l'ecart de tempo s'entend de tout le
     monde, la dissonance ne s'entend que du DJ. Et la roue de
     Camelot ne sert a rien sur une bibliotheque de mariage ou la
     plupart des titres n'ont aucun tag de tonalite — la moitie du
     poids le plus lourd tombait donc dans le vide.

     L'ordre est donc : tempo, style, harmonie. Il reste un ordre
     par DEFAUT : gout.js continue de l'apprendre par DJ, et un DJ
     de club qui mixe en harmonique verra son poids remonter.
     ------------------------------------------------------------ */
  const wH = sansTonalite ? 0 : 0.16 * m('h'), wT = 0.30 * m('tp');
  /* ------------------------------------------------------------
     Ce que la bulle deplace, et ce qu'elle ne touche pas.

     Elle ne baisse ni l'harmonie ni le tempo : un enchainement
     dans le bon style mais injouable reste injouable, et le mode
     bulle ne doit jamais devenir une excuse pour proposer un
     morceau qu'on ne peut pas caler.

     Elle prend en revanche la place de l'ADN de soiree. Les deux
     repondent a la meme question — « ce morceau va-t-il avec le
     contexte ? » — mais la bulle repond avec un morceau reel a la
     place d'une moyenne, et deux reponses concurrentes a la meme
     question s'annulent. On coupe donc l'ADN a presque rien.

     L'energie baisse aussi : une soiree a theme se tient sur un
     plateau, pas sur une pente. La courbe est forcee a « tenir »
     par l'appelant ; ce coefficient evite qu'elle pese encore.
     ------------------------------------------------------------ */
  const wE = 0.15 * m('en') * (B ? 0.55 : 1), wI = 0.14 * m('ti');
  const wBulle = B ? 0.34 : 0;
  const wCrowd = (B ? 0.05 : mode === 'crowd' ? 0.26 : 0.06) * m('cr');
  const wTrend = (B ? 0.03 : mode === 'trend' ? 0.18 : 0.04) * m('td');
  /* ------------------------------------------------------------
     Deux axes ajoutes apres le retour des DJs.

     « Ca propose des trucs qui ne sont plus a la mode » : le moteur
     ignorait les epoques. Un titre de 2012 valait un titre de la
     semaine derniere. Voir epoque.js — ce qui vieillit n'est pas
     l'annee seule, c'est l'annee CROISEE avec la famille de genre :
     la big room se date en cinq ans, la motown jamais.

     « Les sons matchent, mais pas assez » : le moteur savait juger
     si deux morceaux sont COMPATIBLES, jamais si un DJ les enchaine
     reellement. Voir affinites.js, qui relit ses propres soirees.

     Les deux poids s'apprennent comme les six autres : un DJ de
     mariage verra sa fraicheur tomber — les classiques sont le but —
     la ou un DJ de club la verra monter. En bulle, la fraicheur
     compte moins : une soiree annees 80 assume son epoque.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     La fraicheur pese 0,14 et non 0,10 depuis le 14 sept. 2026.

     Les deux axes ajoutes apres coup — la fraicheur et la parente —
     n'avaient jamais ete peses l'un contre l'autre, faute d'un cas
     ou ils se contredisent. Le premier est arrive : derriere un EDM,
     un autre EDM de 2012 (meme famille, quatorze ans de retard)
     battait une tech house de 2025 (famille voisine, actuelle).

     Or « ca propose des trucs qui ne sont plus a la mode » est le
     retour qui a fait naitre l'axe des epoques, et jouer de la big
     room de 2012 en 2026 s'entend dans la salle. Passer d'un EDM a
     une tech house, non : ce sont deux pieces de la meme maison.

     La parente est donc la pour empecher le saut d'un MONDE a
     l'autre — le ragga suivi d'une chanson — pas pour departager
     deux voisins. Quand elle n'a que ca a dire, la fraicheur
     tranche.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     La fraicheur pese 0,14 et non 0,10 depuis le 14 sept. 2026.

     La courbe de parente.js reglait l'essentiel du conflit entre
     les deux axes ajoutes apres coup — un voisin ne perd presque
     rien, seul l'etranger tombe. Il restait un ex aequo : derriere
     un EDM de 2024, un EDM de 2012 parfaitement accorde et cale
     faisait jeu egal avec une tech house de 2025.

     Jeu egal n'est pas une reponse. Jouer de la big room de 2012
     en 2026 s'entend dans la salle ; passer d'un EDM a une tech
     house, non. Les deux axes n'avaient jamais ete peses l'un
     contre l'autre faute d'un cas ou ils se contredisent : c'est
     fait, et c'est la fraicheur qui tranche.
     ------------------------------------------------------------ */
  const wFr = 0.14 * m('fr') * (B ? 0.4 : 1);
  const wAf = 0.12 * m('af');
  /* ------------------------------------------------------------
     Le plancher : ce que le morceau FAIT a la salle.

     Le dernier axe, et le plus lourd des trois ajoutes, parce que
     c'est le seul qui reponde a « ca ne matche pas dans la vraie
     vie ». L'harmonie, le tempo et le genre pouvaient etre parfaits
     tous les trois et la piste se vider quand meme. Voir
     plancher.js. Il compte AUSSI en bulle : une soiree a theme n'est
     pas une excuse pour vider la salle.
     ------------------------------------------------------------ */
  const wPl = 0.17 * m('pl');
  /* ------------------------------------------------------------
     La parente de style, apres le retour du 14 septembre 2026 :
     « quand je mixe Informer, qui est un son un peu reggae, ca me
     donne L'amour, l'amour, l'amour, qui n'a rien a voir ».

     Neuf axes notaient ce morceau, et aucun ne regardait s'il
     appartenait au meme monde que ce qui tournait. Voir
     parente.js. Le poids est lourd — c'est le premier critere
     d'une oreille — et il s'apprend comme les autres : un DJ qui
     saute volontairement d'un genre a l'autre le verra tomber.

     En bulle, il s'efface presque : wBulle fait deja ce travail,
     et en mieux, puisqu'il compare a un ancrage fige.
     ------------------------------------------------------------ */
  const wPa = 0.24 * m('pa') * (B ? 0.3 : 1);
  /* ------------------------------------------------------------
     LE REPERTOIRE — et pourquoi ce poids-la n'est PAS appris.

     Tous les autres axes sont des multiplicateurs appris par
     gout.js : ils disent ce que CE DJ privilegie. Celui-ci ne dit
     pas une preference, il dit un fait sur sa bibliotheque — « ces
     trente titres en cyrillique ne ressemblent a rien du reste de
     ton catalogue ». Le faire apprendre n'aurait aucun sens :
     l'adaptation est deja dans la mesure elle-meme, qui est faite
     sur SA bibliotheque, et dans la porte qui s'ouvre des qu'il en
     joue un.

     Il reste modeste — 0,18 — parce que l'essentiel du travail est
     fait par la relegation dans ordonner(), pas par la note.
     ------------------------------------------------------------ */
  const REP = opt.repertoire || null;
  const wRp = REP ? 0.18 : 0;
  const W = wH + wT + wE + wI + wCrowd + wTrend + wBulle + wFr + wAf + wPl + wPa + wRp;

  /* prepares une fois, pas par morceau */
  const dnaPret = genres.dnaEtendu(dna);
  const M = memoireDe(opt.recent);
  /* La memoire des enchainements de CE DJ, construite une fois par
     appel et non par morceau. Absente, l'axe rend 50 partout et ne
     classe donc personne — le comportement d'avant, exactement. */
  /* Le pas d'energie de CE DJ, quand on l'a mesure. Absent, on
     garde les reperes d'origine : le comportement ne bouge pas. */
  const PASDJ = opt.pas || null;
  const AFF = opt.affinites || null;
  const annee = opt.annee || new Date().getFullYear();
  /* Un titre du client qu'on n'a toujours pas joue prend du poids
     a mesure que la soiree avance : a 14 points fixes, la moitie
     des titres voulus n'etaient jamais sortis en cinq heures. */
  const urgence = 14 + Math.round((opt.avancement || 0) * 26);
  /* Un morceau epingle : la cloture reservee, quand son heure est
     venue. On la retirait des suggestions jusqu'a la fin, puis on
     la remettait dans le vivier en esperant qu'elle gagne — sur
     trente mille candidats, elle ne gagnait jamais. Une reservation
     qui ne ressort pas n'est pas une reservation. */
  const epingle = opt.epingle || null;

  /* Le morceau en cours est-il mesure ? S'il ne l'est pas, comparer
     son energie a celle des autres n'a aucun sens. */
  const curMesure = !!cur.analyzed && !cur.illisible;
  /* Mesure, mais avec une energie illisible : l'axe se neutralise
     comme pour un morceau non mesure, au lieu de rendre NaN. */
  const curEnergie = nombre(cur.energy, null);
  const curMesureEn = curMesure && curEnergie != null;
  const curTimbreOk = curMesure && timbreOk(cur.timbre);

  /* Combien de morceaux de la bibliotheque portent un tempo ? S'ils
     sont trop peu nombreux pour remplir une liste, on ouvre la porte
     a ceux qui n'en ont pas encore : mieux vaut une proposition non
     calee qu'un ecran vide. */
  let avecTempo = 0;
  for (let i = 0; i < library.length && avecTempo < limit * 4; i++)
    if (tempoOk(library[i].bpm)) avecTempo++;
  const accepterSansTempo = avecTempo < limit * 4;

  /* ------------------------------------------------------------
     LE DEMI ET LE DOUBLE, DESORMAIS SUR DEMANDE.

     Un morceau a 64 BPM se cale sous un morceau a 128 : c'est
     musicalement exact, et le moteur le savait. Mais dans une
     liste ou le BPM est maintenant la chose la plus lisible de
     chaque ligne, « 64,0 » sous « 128,0 » se lit comme une panne,
     pas comme une proposition. On le coupe par defaut, et on
     garde le calcul pour qui voudra le rallumer.
     ------------------------------------------------------------ */
  const DEMI_DOUBLE = opt.demiDouble === true;
  const doubleOk = (a, b) => DEMI_DOUBLE && doubleAdmis(a, b);

  /* ------------------------------------------------------------
     LE MORCEAU QUI N'EST PLUS LA.

     « J'ai supprime des musiques de ma bibliotheque et pourtant
       Liaison me les propose toujours au mix. »

     Trois choses differentes se cachaient derriere ce symptome, et
     deux d'entre elles se reglent ici : le fichier efface du
     disque (t.disparu) et le fichier injoignable parce que le
     volume est parti (t.offline). Dans les deux cas le DJ ne peut
     pas le charger sur un deck. Le proposer, c'est lui faire
     perdre le seul temps qu'il n'a pas.

     Mais les deux ne se traitent pas pareil, et c'est la nuance qui
     a failli couter cher :

       — DISPARU : le volume a repondu et le fichier n'y est pas. Il
         est efface. On l'ECARTE. De toute facon main.js l'a deja
         sorti de la bibliotheque a l'import ; ce test est une
         ceinture de securite.

       — HORS LIGNE : le volume n'a pas repondu. Le SSD est dans
         l'autre poche, ou il dormait au moment du stat. On le
         RELEGUE en fin de liste — jamais devant un morceau qu'on
         peut charger — mais on ne l'ecarte pas.

     Ecarter les hors ligne paraissait plus propre : un fichier
     injoignable ne se charge pas sur un deck, a quoi bon le
     proposer. Sauf que le jour ou le disque entier ne repond pas —
     un reveil de veille, un cable mal enfonce — cette regle vide le
     widget d'un coup, en pleine soiree, sans que le DJ ait rien fait
     ni rien perdu pour de bon. C'est exactement la faute que tout ce
     moteur evite ailleurs : on trie, on ne jette pas.
     ------------------------------------------------------------ */
  const jouable = t => !t.disparu;

  /* Les doubles : le morceau en cours sous un autre fichier, et les
     autres versions d'un titre interdit. Voir chansonDe(). */
  const chCur = chansonDe(cur);
  let chInterdites = null;
  if (banned.size) {
    for (const t of library) {
      if (banned.has(keyOf(t))) {
        const ch = chansonDe(t);
        if (ch) (chInterdites || (chInterdites = new Set())).add(ch);
      }
    }
  }
  const double = t => {
    if (!chCur && !chInterdites) return false;
    const ch = chansonDe(t);
    return !!ch && (ch === chCur || (chInterdites !== null && chInterdites.has(ch)));
  };

  /* Le crible, avec son repli par paliers. Il rend la liste des
     morceaux retenus ET la fenetre qui a servi, pour que l'affichage
     puisse dire lesquels sont entres par la porte elargie. */
  const retenir = (marge) => library.filter(t => t !== cur && t.id !== cur.id && !banned.has(keyOf(t)) &&
      (jouable(t) || t.id === epingle) &&
      /* Le morceau epingle traverse le crible de tempo. Sans cette
         exception, une cloture reservee a 118 BPM alors que le set
         a derive vers 132 etait ecartee avant meme d'etre notee :
         on la reservait toute la soiree pour qu'elle ne sorte
         jamais. Elle apparait donc avec son vrai ecart de tempo
         affiche — au DJ de decider s'il la cale ou s'il coupe. */
      /* ------------------------------------------------------------
         Le candidat sans tempo : exclu, alors qu'on venait de
         l'accepter dans la bibliotheque.

         « t.bpm > 0 » ecartait en dur tout morceau au tag de tempo
         absent — exactement ceux que finalize() laisse desormais
         entrer pour que l'analyse de fond les mesure. Pour un DJ
         qui joue un dossier de MP3 achetes sans tag TBPM, AUCUN
         morceau ne passait : « 22 000 titres » d'un cote, « rien ne
         se cale » de l'autre.

         On les accepte donc en dernier recours, quand ceux qui ont
         un tempo ne suffisent pas a remplir la liste. Ils ne
         volent la place de personne : ils comblent un vide.
         ------------------------------------------------------------ */
      (tempoOk(t.bpm)
        ? (sansTempo || t.id === epingle ||
           passeLeCrible(cur.bpm, t.bpm, marge, doubleOk(cur, t)))
        : accepterSansTempo) &&
      /* En dernier : l'identite de chanson ne se calcule ainsi que pour
         ce qui a passe le crible, pas pour toute la bibliotheque. */
      !double(t));

  /* La fenetre demandee : celle du DJ si elle est apprise, sinon 3 %. */
  const fenetreVoulue = (typeof opt.marge === 'number' && isFinite(opt.marge))
    ? Math.max(0.01, Math.min(0.12, opt.marge)) : FENETRE;
  let fenetreUtilisee = fenetreVoulue;
  let retenus = retenir(fenetreVoulue);
  /* ------------------------------------------------------------
     Le repli, et pourquoi il compte autant que la fenetre.

     Resserrer a 3 % sans repli, c'est rendre le widget vide a un
     DJ de mariage dont la bibliotheque est eparpillee entre 90 et
     150 BPM. La fenetre dit ce qu'on PREFERE ; les paliers disent
     ce qu'on accepte de montrer plutot que de ne rien montrer.

     On s'arrete au premier palier qui remplit la liste : tant que
     trois propositions calees existent, on ne va pas chercher la
     quatrieme a huit pour cent.

     « Remplir », c'est avec ce qui finira VRAIMENT dans la liste
     (audit du 5 octobre 2026) : des CHANSONS — quatre versions d'un
     titre ne font qu'une ligne apres sansDoubles() — et des morceaux
     qu'on peut CHARGER. Compter les fichiers d'un SSD debranche
     arretait le repli sur cinq propositions inchargeables, alors
     que dix titres du disque interne attendaient a 4 %.
     ------------------------------------------------------------ */
  const pleins = l => {
    const vues = new Set(), objets = new Set();
    let k = 0;
    for (const t of l) {
      if (t.offline || objets.has(t)) continue;
      objets.add(t);
      const ch = chansonDe(t);
      if (ch) { if (vues.has(ch)) continue; vues.add(ch); }
      if (++k >= limit) break;
    }
    return k;
  };
  if (!sansTempo) {
    for (const palier of PALIERS) {
      if (pleins(retenus) >= limit) break;
      if (palier !== null && palier <= fenetreUtilisee) continue;
      fenetreUtilisee = palier;
      retenus = retenir(palier);
    }
  }

  const candidats = retenus
    .map(t => {
      /* ------------------------------------------------------------
         Un seul critere : l'analyse a-t-elle tourne ?

         Le test disait « analyse faite ET energie posee ». Il ne
         valait rien : finalize() pose une energie de 5 et un timbre
         [5,5,5] sur TOUS les morceaux, analyses ou non, pour que le
         widget puisse s'ouvrir en trois secondes. Rien n'est donc
         jamais nul, et la moitie du test etait toujours vraie.

         Pire : deux morceaux non analyses portent le meme timbre
         [5,5,5], et timbreScore d'un vecteur avec lui-meme vaut
         100 sur 100. Le morceau jamais ecoute ne recevait pas 60
         comme je le croyais, il recevait le maximum.

         C'est ce que mon premier correctif avait manque, parce que
         mon essai fabriquait des morceaux a la main avec timbre a
         null au lieu de les faire passer par finalize(). La
         correction marchait sur l'etabli et pas en cabine.
         ------------------------------------------------------------ */
      t.mesure = !!t.analyzed && !t.illisible;   /* illisible = valeurs par defaut, pas une mesure */
      const h = sansTonalite ? 50 : (cleOk(t.key) ? harmScore(cur.key, t.key) : H_INCONNU);
      const tp = sansTempo ? TEMPO_MUET : tempoScore(cur.bpm, t.bpm, doubleOk(cur, t));
      /* ------------------------------------------------------------
         « Inconnu » n'est pas « parfait ».

         Ces deux lignes remplacaient une mesure absente par une
         valeur neutre : energie 5 contre energie 5, et timbre nul
         note 60. Neutre voulait dire BON. Le calcul :

           energyScore(5, 5, 'up')  =  77,6
           timbreScore(null, null)  =  60

         Or l'energie et le timbre pesent 29 % de la note. Un morceau
         jamais analyse encaissait donc 29 % de points GRATUITS,
         pendant qu'un morceau reellement mesure, mais dont l'energie
         collait moins bien, tombait a 74. L'inconnu battait le connu.

         C'est ce qui a produit une nappe d'ambiance derriere un
         morceau de club : elle passait le crible de tempo grace au
         BPM invente par rekordbox, ne perdait rien sur l'harmonie
         faute de tonalite, et raflait les 29 % restants sans avoir
         jamais ete ecoutee.

         Le defaut existait avant, mais il ne se voyait pas : la
         bibliotheque ecartait les morceaux non mesures. Depuis
         qu'ils y entrent — pour que l'analyse de fond puisse les
         traiter — il fallait apprendre au moteur a s'en mefier.

         Un morceau non mesure vaut donc BAS sur ces deux axes : il
         ne sort que s'il n'y a rien de mieux. Et quand le morceau EN
         COURS n'est pas mesure non plus, la comparaison d'energie ne
         veut plus rien dire pour personne : on neutralise l'axe pour
         tout le monde au lieu de punir au hasard.
         ------------------------------------------------------------ */
      /* Une energie ou un timbre illisibles sur un morceau « mesure »
         valent une mesure absente — voir nombre() en tete de fichier. */
      const tEnergie = nombre(t.energy, null);
      const en = curMesureEn
        ? ((t.mesure && tEnergie != null) ? energyScore(curEnergie, tEnergie, arc, PASDJ) : EN_INCONNU)
        : EN_NEUTRE;
      const ti = (curTimbreOk && t.mesure && timbreOk(t.timbre)) ? timbreScore(cur.timbre, t.timbre) : TI_INCONNU;
      const cr = crowdScore(t, dna, dnaPret);
      const td = trends.has(keyOf(t)) ? trends.get(keyOf(t)) : 20;
      /* note() rend aussi la reponse a « dans la bulle ? » : la
         calculer une seconde fois refaisait le rapprochement de
         familles et la lecture d'annee pour chaque candidat. */
      const nb = B ? bulle.note(t, B) : null;   /* note ET appartenance, en un calcul */
      const fr = epoque.fraicheur(t, annee);
      const af = AFF ? affinites.score(cur, t, AFF) : 50;
      const pl = plancher.continuite(cur, t, arc);
      const pa = parente.score(cur, t);
      const rp = REP ? repertoire.score(t, REP.centre, REP.ouvertes) : 100;
      let total = (h * wH + tp.s * wT + en * wE + ti * wI + cr * wCrowd + td * wTrend
                   + (nb ? nb.note * wBulle : 0) + fr * wFr + af * wAf + pl * wPl
                   + pa * wPa + rp * wRp) / W;
      if (mode === 'deep') total += (100 - (popDe(t) || 40)) * 0.06;
      /* ------------------------------------------------------------
         La notoriete, qui n'etait nulle part.

         Le moteur savait noter l'accord, le tempo, l'energie, le
         timbre et le genre. Il ne savait pas noter « c'est un
         tube ». Or c'est le premier critere d'un DJ de mariage, et
         l'inverse exact du critere d'un DJ de club — les deux
         gouts les plus repandus, et aucun des deux n'etait
         exprimable.

         Le terme vaut zero tant que rien n'est appris : le
         comportement par defaut ne bouge pas d'un point. Il devient
         positif pour qui joue les tubes, negatif pour qui creuse.
         ------------------------------------------------------------ */
      const kPop = typeof P.pop === 'number' && isFinite(P.pop) ? Math.max(-1, Math.min(1, P.pop)) : 0;
      const noto = kPop ? (popDe(t) - 50) * kPop * 0.30 : 0;
      const voc = cur.vocal && t.vocal ? -6 : 0;
      /* Un titre demande par le client remonte, mais ne double jamais un
         morceau injouable : le bonus s'ajoute au score, il ne le remplace pas. */
      const ask = wanted.has(t.id) ? urgence : 0;
      /* Un morceau epingle echappe a la penalite de variete : c'est
         un choix delibere, pas une proposition parmi d'autres. Sans
         cette exception, une cloture dont l'artiste venait d'etre
         joue perdait quarante points et retombait dans la liste. */
      const pin = epingle && t.id === epingle ? 45 : 0;
      /* Un DJ de mariage rejoue le meme artiste deux fois dans la
         nuit et personne ne s'en plaint ; un DJ de club ne le fait
         jamais. L'echelle de la penalite est donc apprise, elle
         aussi. */
      const va = pin ? 0 : penaliteVariete(t, M, { sansFamille: !!B }) * ECHELLE_VARIETE;
      total = Math.max(4, Math.min(99, Math.round(total + voc + ask + va + pin + noto)));
      /* La ceinture : si une valeur illisible a encore echappe aux
         gardes ci-dessus, ce candidat passe en queue au lieu de rendre
         le tri incoherent pour TOUTE la liste (voir nombre()). */
      if (!isFinite(total)) total = 4;
      return { track: t, h: h, tempo: tp, energyScore: en, timbreScore: ti, crowd: cr, trend: td,
               client: wanted.has(t.id), variete: va, cloture: !!pin, total: total,
               fraicheur: fr, affinite: af, plancher: pl, parente: pa,
               repertoire: rp,
               repertoireDit: (REP && rp < RELEGUE) ? repertoire.raison(t, REP.centre) : null,
               plancherDit: plancher.raison(cur, t, arc),
               parenteDit: parente.raison(cur, t),
               pourquoi: AFF ? affinites.explication(cur, t, AFF) : null,
               age: epoque.raison(t, annee),
               bulle: nb ? nb.note : null,
               /* La cloture epinglee traverse le crible et la porte de la
                  bulle — c'est un choix delibere du DJ. Mais elle ne
                  doit pas se faire passer pour ce qu'elle n'est pas :
                  un reggaeton de 2022 en cloture d'une soiree annees 80
                  s'affiche CLOTURE ET HORS BULLE. */
               dansBulle: B ? nb.dedans : true,
               /* Entre par la porte elargie : le DJ doit le lire sur la
                  ligne, pas le decouvrir au casque. */
               horsFenetre: !sansTempo && tp.pct != null && tp.pct > fenetreVoulue * 100 + 0.01,
               fenetre: Math.round(fenetreVoulue * 1000) / 10,
               epinglee: !!pin,
               rejoue: !pin && !!((M.titres && M.titres.has(t.id)) ||
                                  (M.chansons && M.chansons.size && M.chansons.has(chansonDe(t)))),
               transition: transitionOf(cur, t, tp, h) };
    })
    .sort((a, b) => b.total - a.total);

  /* ------------------------------------------------------------
     Le mesure passe devant, quand il y en a assez.

     Baisser la note d'un morceau inconnu ne suffit pas : sur une
     bibliotheque a peine importee, ils sont des milliers et
     finissent par remplir la liste a force de nombre. Tant qu'il
     existe de quoi remplir la liste avec des morceaux reellement
     ecoutes, on ne propose qu'eux.

     Le seuil est le double de la liste, pas son exact compte : il
     faut de quoi choisir, pas seulement de quoi remplir. En
     dessous, on melange — sinon l'application ne proposerait rien
     pendant la premiere demi-heure d'analyse, ce qui serait pire.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     La porte de la bulle, appliquee APRES la notation.

     On aurait pu ecarter les morceaux hors bulle des le crible, et
     c'aurait ete plus rapide. Mais alors une bulle trop etroite —
     un genre rare, une annee peu representee — rendrait une liste
     vide, et « rien ne se cale » est la reponse que cette session
     entiere a passe a faire disparaitre. On ferme donc la porte
     tant qu'il y a de quoi remplir la liste, et on l'ouvre plutot
     que de ne rien proposer : les morceaux hors bulle sortent
     alors etiquetes comme tels, au DJ de trancher.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     Ordonner un groupe, sans jamais en perdre un morceau.

     Ces deux preferences — l'epoque connue, l'analyse faite —
     etaient appliquees a la liste ENTIERE, apres le tri par
     appartenance a la bulle. Elles le defaisaient donc : sur
     quatre titres du theme pas encore analyses et vingt titres
     hors theme analyses, demander cinq propositions rendait cinq
     titres hors theme, quand en demander trois en rendait trois
     dans le theme. Le meme defaut que la porte etait censee
     corriger, revenu par une autre porte — et il frappait pendant
     la premiere heure, quand l'analyse de fond n'a encore rien
     mesure.

     Les preferences s'appliquent donc DANS chaque groupe, et
     mettent en tete plutot que d'ecarter.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     Le seuil du morceau qui casse la piste.

     Mesure faite sur le cas reel : derriere un disco a 128, un slow
     RnB a 64 BPM passait encore troisieme. Son tempo valait 100 sur
     100 — 64 x 2 = 128, la famille RnB autorise le demi-tempo, et
     c'est legitime pour un morceau en trap a 70 — mais son plancher
     valait 4. La porte de genre ne pouvait pas trancher : dans la
     meme famille, un slow et un titre en demi-tempo portent la meme
     etiquette. Seul le signal les separe.

     On ne le JETTE pas, fidelement au reste de ce fichier : sur une
     petite bibliotheque, une proposition tiede vaut mieux qu'une
     liste vide. On le met derriere tout le reste, et il ne ressort
     que s'il n'y a plus rien d'autre.
     ------------------------------------------------------------ */
  const CASSE = 12;

  const ordonner = (groupe) => {
    let out = groupe;
    /* ------------------------------------------------------------
       Une soiree annees 80 jouee a moitie par des morceaux sans
       annee n'est pas une soiree annees 80.

       Mesure sur 22 000 titres dont deux tiers dates : la premiere
       version laissait 62 des 120 titres joues sans annee du tout.
       Ils ne sont pourtant pas fautifs — leur tag manque, c'est
       tout — et l'axe des epoques leur coutait moins que ce qu'un
       tempo parfait leur rapportait. Tant qu'il y a de quoi remplir
       la liste avec des morceaux dates, eux passent devant.
       ------------------------------------------------------------ */
    if (B && B.avecAnnees) {
      const dates = [], sans = [];
      for (const c of out) (bulle.anneeDe(c.track) != null ? dates : sans).push(c);
      if (dates.length >= limit) out = dates.concat(sans);
    }
    /* Et le mesure passe devant l'inconnu, quand il y en a assez :
       baisser la note d'un morceau jamais ecoute ne suffit pas, ils
       sont des milliers sur une bibliotheque a peine importee et
       finissent par remplir la liste a force de nombre. Le seuil est
       le double de la liste, pas son exact compte : il faut de quoi
       choisir, pas seulement de quoi remplir. */
    const mes = [], autres = [];
    for (const c of out) (c.track.mesure ? mes : autres).push(c);
    out = mes.length >= limit * 2 ? mes.concat(autres) : out;
    /* ------------------------------------------------------------
       Le corps etranger passe derriere — sans jamais disparaitre.

       « Certains DJ ont des sons bizarres d'autres pays dans la
         bibliotheque, ceux-la on va eviter de les proposer. »

       « Eviter », pas « interdire » : sur une petite bibliotheque, ou
       a 4 h du matin quand tout le reste a ete joue, une proposition
       inattendue vaut mieux qu'une liste vide. Il sort donc en
       dernier, avec sa raison ecrite sur la ligne, et il remonte au
       rang normal des que le DJ en a joue un — c'est repertoire.js
       qui ouvre la porte, ici on ne fait que ranger.
       ------------------------------------------------------------ */
    if (REP) {
      const dedans = [], dehors = [];
      for (const c of out) ((c.repertoire != null && c.repertoire < RELEGUE) ? dehors : dedans).push(c);
      if (dehors.length && dedans.length) out = dedans.concat(dehors);
    }
    /* Et par-dessus tout le reste : ce qui vide la salle passe en
       dernier, quelles que soient ses autres qualites. */
    /* Une acapella, un karaoke, une boucle : le tempo et la tonalite
       collent, mais la piste n'entend qu'une voix ou un rythme nu. Meme
       rang que ce qui casse la salle : derriere, jamais jete. Sauf si
       le client l'a demande ou si le DJ l'a reserve. */
    const tiennent = [], cassent = [];
    for (const c of out)
      ((c.plancher != null && c.plancher < CASSE) ||
       (!c.client && !c.epinglee && versions.estOutil(c.track)) ? cassent : tiennent).push(c);
    out = cassent.length ? tiennent.concat(cassent) : out;

    /* La derniere preference, donc la plus forte : un morceau qu'on
       ne peut pas charger sur un deck ne passe jamais devant un
       morceau qu'on peut charger. Il reste visible — le disque peut
       revenir avant la fin du morceau en cours — mais il attend. */
    const ici = [], ailleurs = [];
    for (const c of out) (c.track.offline ? ailleurs : ici).push(c);
    return ailleurs.length && ici.length ? ici.concat(ailleurs) : out;
  };

  let vivier = candidats;
  if (B) {
    /* ------------------------------------------------------------
       La porte trie, elle ne jette pas.

       Premiere version : « si les morceaux dans la bulle ne
       remplissent pas la liste, on prend la liste normale ». Elle
       jetait donc les morceaux DANS la bulle. Avec quatre titres
       dans le theme et une licence qui en ouvre cinq, le DJ
       recevait cinq propositions hors sujet — alors qu'a trois, il
       en recevait trois, toutes bonnes. Le client qui paie le plus
       recevait le pire resultat, et le mode avait l'air de
       s'eteindre tout seul.

       On met donc ce qui est dans la bulle DEVANT, et on complete
       avec le reste. La liste reste pleine, et ce qui deborde du
       theme est marque comme tel.
       ------------------------------------------------------------ */
    const dans = [], dehors = [], revus = [];
    for (const c of candidats) {
      /* ------------------------------------------------------------
         Un morceau deja passe ce soir ne remplit pas la bulle.

         Mesure, et c'est la mesure qui a tranche : une soiree a
         theme de 120 enchainements sur 22 000 titres ne tenait plus
         que 24 morceaux distincts. La porte classait par
         appartenance avant de regarder la note, si bien qu'un titre
         du theme deja joue passait devant un titre neuf hors theme —
         et la nuit tournait en boucle sur une poignee de morceaux.
         Rejouer cinq fois le meme titre gache une soiree bien plus
         surement qu'un ecart de style.

         L'ordre est donc : dans la bulle et pas encore joue, puis
         hors bulle et pas encore joue, puis le reste. Chaque groupe
         reste classe par note.
         ------------------------------------------------------------ */
      if (c.rejoue) revus.push(c);
      else if (c.dansBulle || c.epinglee) dans.push(c);
      else dehors.push(c);
    }
    /* Compter les CHANSONS, pas les fichiers : deux copies d'un meme
       titre dans la bulle ne remplissent pas deux lignes. */
    vivier = sansDoubles(dans, limit).length >= limit ? ordonner(dans)
                                  : ordonner(dans).concat(ordonner(dehors), ordonner(revus));
  } else {
    vivier = ordonner(candidats);
  }
  return versionPreferee(sansDoubles(vivier, limit), vivier, opt.version);
}

/* ------------------------------------------------------------
   La bonne version, a la meme place.

   La chanson garde le rang qu'elle a gagne ; seul le fichier change,
   pour celui que le DJ prefere (longue pour le club, courte pour le
   mariage). L'autre version doit s'enchainer presque aussi bien : on
   ne troque pas un enchainement propre contre une intro.
   ------------------------------------------------------------ */
const ECART_VERSION = 15;
function versionPreferee(liste, vivier, pref) {
  if (pref !== 'longue' && pref !== 'courte') return liste;
  const parChanson = new Map();
  liste.forEach((c, i) => { const ch = chansonDe(c.track); if (ch && !c.epinglee) parChanson.set(ch, i); });
  const out = liste.slice();
  for (const c of vivier) {
    const i = parChanson.get(chansonDe(c.track));
    if (i === undefined || c === out[i]) continue;
    if (c.track.offline || (liste[i].track.mesure && !c.track.mesure)) continue;
    if (c.total < liste[i].total - ECART_VERSION) continue;
    if (c.plancher != null && c.plancher < 12) continue;
    if (versions.mieux(out[i].track, c.track, pref)) out[i] = c;
  }
  return out;
}

/* Une chanson, une ligne : la mieux placee de ses copies garde la
   place, les autres cedent la leur au suivant. Sans identite (pas
   d'artiste ou pas de titre), un morceau n'est le double de rien —
   sauf de lui-meme : le MEME objet present deux fois dans la
   bibliotheque (une source lue deux fois) ne prend qu'une ligne. */
function sansDoubles(liste, limit) {
  const out = [], vues = new Set(), objets = new Set();
  for (const c of liste) {
    if (out.length >= limit) break;
    if (objets.has(c.track)) continue;
    objets.add(c.track);
    const ch = chansonDe(c.track);
    if (ch) { if (vues.has(ch)) continue; vues.add(ch); }
    out.push(c);
  }
  return out;
}


/* ============================================================
   Plan de mix — les instants, pas les intentions.

   Une suggestion ne vaut rien si elle ne dit pas quand agir.
   Avec la structure des deux morceaux, on calcule trois reperes
   sur la timeline du morceau qui tourne :
     lance   — ou demarrer la platine B
     bascule — ou echanger les basses
     sors    — ou couper A
   Les durees de B sont converties au tempo reellement joue :
   un morceau cale de 120 a 124 voit son intro raccourcir.
   ============================================================ */
const mmss = t => {
  if (!isFinite(t) || t < 0) t = 0;
  /* ------------------------------------------------------------
     La minute qu'on oubliait de reporter.

     Les secondes etaient arrondies APRES avoir calcule les minutes.
     A 179,7 s, la minute vaut 2 et les secondes arrondissent a 60 :
     le code remettait les secondes a zero sans avancer la minute et
     affichait « 2:0 » — pour un point situe a 3:00.

     Un repere de mix faux d'une MINUTE, et il tombait environ une
     fois sur quatre. Le DJ lance sa platine B trop tot, en direct.

     On arrondit donc d'abord, on decoupe ensuite.
     ------------------------------------------------------------ */
  const total = Math.round(t);
  const m = Math.floor(total / 60), s = total % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
};

function mixPlan(cur, next, curS, nextS, tp) {
  cur = cur || {}; next = next || {};
  /* Sans tempo des deux cotes, le plan n'a pas de sens : un BPM absent
     donnait un etirement nul, une intro « infinie » et un plan
     annonce sur « Lance a 0:45 » avec 93 mesures de recouvrement ;
     deux absents, « Lance a 0:00 ». Un repere faux est pire qu'aucun. */
  const bA = cur && tempoOk(cur.bpm) ? Number(cur.bpm) : (curS && tempoOk(curS.bpm) ? Number(curS.bpm) : 0);
  const bB = next && tempoOk(next.bpm) ? Number(next.bpm) : (nextS && tempoOk(nextS.bpm) ? Number(nextS.bpm) : 0);
  if (!(bA > 0) || !(bB > 0)) {
    return { ok: false, note: 'Tempo inconnu — pas de repère de mix tant qu\'il n\'est pas mesuré.' };
  }
  if (!tempoOk(cur.bpm) || !tempoOk(next.bpm)) {
    cur = Object.assign({}, cur, { bpm: bA });
    next = Object.assign({}, next, { bpm: bB });
    tp = null;
  }
  tp = tp || tempoScore(cur.bpm, next.bpm);
  const ratio = tp.ratio || 1;
  /* B joue au tempo de A : ses durees se contractent ou s'etirent */
  const stretch = (next.bpm * ratio) / (cur.bpm || next.bpm);

  if (!curS || !curS.ok || !nextS || !nextS.ok) {
    return {
      ok: false,
      note: 'Analyse des points de mix en cours — les repères arrivent dans un instant.'
    };
  }

  /* ------------------------------------------------------------
     Des reperes qu'on peut suivre, ou aucun.

     Banc de robustesse, 27 septembre 2026. Deux defauts, tous deux
     visibles en cabine :

       — une structure abimee (cache d'une ancienne version, fichier
         tronque, champ manquant) donnait des NaN partout. mmss() les
         affichait « 0:00 » : « Lance a 0:00, bascule les basses a
         0:00, sors A a 0:00 », un plan faux annonce avec assurance.
         On refuse maintenant, et on dit pourquoi.

       — sur un morceau court — un jingle, un edit de trente
         secondes, une batterie qui n'arrive qu'a la fin — le plancher
         « jamais dans l'intro de A, plus une phrase » tombait APRES
         la fin du morceau. Le plan disait « lance a 0:36, sors A a
         0:08 » : lancer B huit secondes apres la fin de A, et couper
         A avant de l'avoir lance. On garde le calcul, mais on le
         borne au morceau : lancer au plus tard une mesure avant la
         fin, basculer puis sortir dans l'ordre, jamais apres la fin.
     ------------------------------------------------------------ */
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  if (num(curS.duration) == null || !(curS.duration > 0) || num(curS.readyAt) == null ||
      num(curS.outPoint) == null || num(nextS.readyAt) == null) {
    return { ok: false, note: 'Repères de mix illisibles sur ce morceau — cale-le au casque.' };
  }
  const beat = 60 / (cur.bpm || 124);
  const bar = beat * 4;
  const phrase = beat * 32;
  const fin = curS.duration;
  curS = Object.assign({}, curS, {
    firstBeat: num(curS.firstBeat) == null ? 0 : curS.firstBeat,
    lastCall: num(curS.lastCall) == null ? Math.max(0, fin - phrase) : curS.lastCall
  });
  nextS = Object.assign({}, nextS, { inPoint: num(nextS.inPoint) == null ? 0 : nextS.inPoint });

  /* l'intro de B, telle qu'elle durera une fois calee sur A */
  const introPlayed = Math.max(0, (nextS.readyAt - nextS.inPoint) / stretch);

  /* on veut que la batterie de B arrive pile quand celle de A part */
  let start = curS.outPoint - introPlayed;
  const floor = curS.readyAt + phrase;                 /* jamais dans l'intro de A */
  if (start < floor) start = floor;
  /* Calage sur la grille de phrases de A, vers le bas.
     Arrondir au plus proche ferait parfois entrer B apres la sortie
     de A : un trou sans batterie, la faute qui vide une piste.
     En arrondissant vers le bas, le pire cas est une phrase de
     double batterie — exactement ce que gere la bascule de basses. */
  const snap = curS.firstBeat + Math.floor((start - curS.firstBeat) / phrase) * phrase;
  if (snap >= floor && snap < curS.duration) start = snap;

  /* Les bornes : voir plus haut. Elles ne mordent que quand le
     calcul sortait du morceau. */
  start = Math.max(0, Math.min(start, fin - bar));
  const swap = Math.max(start, Math.min(fin, Math.max(start + bar, curS.outPoint)));
  const outAt = Math.max(swap, Math.min(fin, Math.max(swap + phrase, curS.lastCall)));
  const overlapBars = Math.max(1, Math.round((outAt - start) / bar));

  /* une intro courte ne laisse pas le temps de fondre */
  const tight = introPlayed < bar * 4;

  return {
    ok: true,
    start: Math.round(start * 10) / 10,
    swap: Math.round(swap * 10) / 10,
    out: Math.round(outAt * 10) / 10,
    startLabel: mmss(start),
    swapLabel: mmss(swap),
    outLabel: mmss(outAt),
    overlapBars: overlapBars,
    introPlayed: Math.round(introPlayed),
    outroBars: curS.outroBars,
    tight: tight,
    stretch: Math.round(stretch * 1000) / 1000,
    text: tight
      ? 'Lance à ' + mmss(start) + ', B entre vite — coupe A à ' + mmss(swap) + '.'
      : 'Lance à ' + mmss(start) + ', bascule les basses à ' + mmss(swap) + ', sors A à ' + mmss(outAt) + '.'
  };
}

/* ============================================================
   Sauvetage — le dancefloor se vide.

   On jette la courbe de soiree par la fenetre. Ce qui compte :
   un titre que la salle reconnait des la premiere mesure, assez
   fort, et mixable tout de suite depuis ce qui tourne. On penalise
   les intros longues : a 2 h du matin, personne n'attend 45 s.
   ============================================================ */
function rescue(cur, library, opt) {
  opt = opt || {};
  const dna = opt.dna || {};
  const banned = ensemble(opt.banned);
  const structures = (opt.structures && typeof opt.structures.get === 'function') ? opt.structures : new Map();
  const wanted = ensemble(opt.wanted);
  /* Les valeurs sures du DJ (1.10.0) : la liste qu'il s'est faite pour
     les moments difficiles. Il l'a eprouvee devant du monde, nous non :
     elle passe devant nos calculs, et seuls le tempo et le fichier
     manquant peuvent l'ecarter. */
  const sures = ensemble(opt.sures);
  const limit = borneLimite(opt.limit, 3);
  if (!cur || typeof cur !== 'object') return [];
  library = bibliothequeSaine(library);
  /* Meme raison que dans suggest() : sans tempo on ne cale pas, mais
     on propose quand meme. Un bouton de sauvetage qui repond « rien »
     est exactement l'inverse de ce pour quoi il existe. */
  const sansTempo = !tempoOk(cur.bpm);
  /* Les doubles du morceau en cours, et les versions d'un titre
     interdit : memes raisons que dans suggest(). */
  const chCur = chansonDe(cur);
  const chInterdites = new Set();
  if (banned.size) for (const t of library) if (banned.has(keyOf(t)) && chansonDe(t)) chInterdites.add(chansonDe(t));

  /* Le sauvetage ignore la courbe de soiree, mais pas la memoire :
     remonter la piste avec le meme artiste qu'il y a trois titres
     s'entend, meme a 2 h du matin. La penalite est reduite de
     moitie — sauver la piste passe avant la variete. */
  const M = memoireDe(opt.recent);
  const dnaPret = genres.dnaEtendu(dna);
  /* Le sauvetage reste dans la bulle. Une soiree annees 80 dont la
     piste se vide veut un tube des annees 80, pas un tube. Comme
     ailleurs, la porte s'ouvre plutot que de ne rien rendre. */
  const B = (opt.bulle && !opt.bulle.impossible) ? opt.bulle : null;

  const out = [];
  for (const t of library) {
    /* Meme raison que dans suggest() : un morceau sans tag de tempo
       n'est pas un mauvais morceau, c'est un morceau pas encore
       mesure. Le bouton de sauvetage ne peut pas se permettre de
       l'ignorer — c'est souvent le seul vivier disponible. */
    if (t === cur || t.id === cur.id || banned.has(keyOf(t))) continue;
    /* Un fichier efface ne sauve aucune piste. Un fichier sur un
       disque parti non plus — et ici, contrairement a suggest(), on
       l'ecarte vraiment : le sauvetage sert a charger un titre dans
       les trente secondes, pas a esperer qu'un volume revienne. */
    if (t.disparu || t.offline) continue;
    /* Une voix seule ne remplit pas une piste qui se vide. */
    if (versions.estOutil(t) && !sures.has(t.id) && !wanted.has(t.id)) continue;
    if (!tempoOk(t.bpm) && !sansTempo) continue;
    const tp = sansTempo ? { s: 50, pct: null, ratio: 1, delta: 0, muet: true }
                         : tempoScore(cur.bpm, t.bpm, opt.demiDouble === true && doubleAdmis(cur, t));
    /* Le sauvetage est le moment ou l'on cale le plus vite et le plus
       mal : la fenetre y est plus stricte qu'ailleurs, pas plus
       large. Au-dela de trois pour cent, on ne rattrape pas une
       piste qui se vide, on l'acheve. */
    const sure = sures.has(t.id);
    if (!sansTempo && tp.pct > (sure ? 6 : 3)) continue;      /* injouable maintenant : on passe */
    /* Apres la fenetre : l'identite ne se calcule que pour ce qui reste. */
    const ch = chansonDe(t);
    if (ch && (ch === chCur || chInterdites.has(ch))) continue;
    /* ------------------------------------------------------------
       Le sauvetage ne fait jamais retomber la salle.

       C'est le seul endroit de l'application ou la regle est
       absolue : on appuie sur SOS quand la piste se vide. Proposer
       un morceau qui la vide davantage n'est pas une suggestion
       moins bonne que les autres, c'est l'inverse du bouton. Un
       candidat qui casse le plancher est donc ecarte, pas penalise.
       ------------------------------------------------------------ */
    const pl = plancher.continuite(cur, t, 'up');
    if (pl < 30 && !sure) continue;

    const h = harmScore(cur.key, t.key);

    /* ------------------------------------------------------------
       L'energie, et le morceau pas encore analyse.

       Cette ligne rejetait tout ce qui est sous 6 sur 10 — logique
       pour un bouton de sauvetage. Sauf qu'un morceau dont
       l'analyse n'a pas encore tourne recoit une energie NEUTRE de
       5, posee par finalize(). Et 5 est inferieur a 6.

       Consequence, reproduite : sur une bibliotheque fraichement
       importee, 100 % des titres valent 5, donc 100 % sont
       rejetes, donc SOS repond « rien de mixable » — au moment
       precis ou le DJ en a besoin, c'est-a-dire au debut, quand
       l'analyse de fond n'a eu le temps de traiter que quelques
       dizaines de morceaux.

       On distingue donc « energie faible, mesuree » de « energie
       inconnue ». Un titre non analyse reste candidat : sa
       notoriete dit deja s'il remonte une salle, et c'est meme le
       critere principal d'un sauvetage.
       ------------------------------------------------------------ */
    /* Une energie illisible sur un morceau analyse vaut « pas
       mesuree » : sinon « Énergie NaN/10 » s'affichait, et la note
       du sauvetage devenait NaN. */
    const mesuree = !!t.analyzed && nombre(t.energy, null) != null;   /* finalize() pose une energie sur tout : seul analyzed fait foi */
    const e = nombre(t.energy, 5);
    const pop = popDe(t);
    /* ------------------------------------------------------------
       « Assez fort » est relatif a la salle, pas a une constante.

       Cette ligne disait « energie sous 5,4 sur 10 : ecarte », en
       absolu. Mesure faite sur une bibliotheque de bar — ambient,
       jazz, bossa, RnB, deep house, energies 2 a 6 — le sauvetage
       rendait une liste VIDE 25 fois sur 30. Le DJ de bar appuie sur
       SOS et Liaison lui repond « rien de mixable » alors qu'il a
       mille cinq cents morceaux qui conviennent.

       Le defaut est anterieur a cette version ; il ne se voyait pas
       parce que les essais partaient tous de bibliotheques de club.
       Ce que le bouton veut dire, c'est « donne-moi plus fort que ce
       qui tourne » — et depuis plancher.js, on sait le calculer. Un
       candidat qui RELEVE le plancher reste donc candidat, meme si
       son energie absolue est basse : dans un bar, 5 sur 10 derriere
       un 3 sur 10, c'est exactement le sauvetage.
       ------------------------------------------------------------ */
    const releve = pl >= 88;                                  /* egal ou plus fort */
    if (mesuree && e < 5.4 && !releve && !sure) continue;
    if (!mesuree && pop < 30 && !sure) continue;
    /* pas encore analyse : c'est la notoriete qui tient lieu d'impact */

    /* reconnaissance immediate : notoriete d'abord, ADN de la salle ensuite */
    const fam = pop * 0.62 + crowdScore(t, dna, dnaPret) * 0.38;

    /* impact : energie, voix, et une intro courte */
    const st = structures.get(t.id);
    const introBars = st && st.ok && nombre(st.introBars, null) != null ? nombre(st.introBars, null) : null;
    const quick = introBars == null ? 60 : Math.max(0, 100 - Math.max(0, introBars - 4) * 9);
    const impact = (mesuree ? e * 7 : pop * 0.62)
                 + (t.vocal ? 14 : 0) + quick * 0.3;

    const nb = B ? bulle.note(t, B) : null;
    let total = Math.round(
      tp.s * 0.24 + h * 0.12 + fam * 0.31 + Math.min(100, impact) * 0.21 + pl * 0.12
    ) + (wanted.has(t.id) ? 12 : 0) + Math.round(penaliteVariete(t, M, { sansFamille: !!B, rejeu: true }) * 0.5)
      + (nb ? Math.round((nb.note - 50) * 0.24) : 0);
    /* Meme ceinture que dans suggest() : un NaN residuel ne doit pas
       rendre le tri incoherent pour les autres. */
    if (!isFinite(total)) total = 4;
    out.push({
      track: t, total: Math.max(4, Math.min(99, total)),
      bulle: nb ? nb.note : null, dansBulle: nb ? nb.dedans : true,
      tempo: tp, h: h, fam: Math.round(fam), energy: e, plancher: pl,
      introBars: introBars, client: wanted.has(t.id), sure: sure,
      why: wanted.has(t.id) ? 'Demandé par le client'
        : sure ? 'Dans tes valeurs sûres'
        : (introBars != null && introBars <= 4
            ? 'Entre en ' + introBars + ' mesures'
            : (pop >= 70 ? 'La salle la connaît'
               : (mesuree ? 'Énergie ' + e + '/10' : 'Valeur sûre'))),
      transition: transitionOf(cur, t, tp, h)
    });
  }
  const classes = out.sort((a, b) => (b.sure ? 1 : 0) - (a.sure ? 1 : 0) || b.total - a.total);
  if (B) {
    /* Meme regle que dans suggest() : ce qui est dans la bulle passe
       devant, le reste complete. Un sauvetage qui rendrait trois
       titres hors theme alors qu'il en existait deux dans le theme
       serait le pire moment pour perdre la soiree. */
    const dans = [], dehors = [];
    for (const c of classes) (c.dansBulle ? dans : dehors).push(c);
    const seuls = sansDoubles(dans, limit);
    return seuls.length >= limit ? seuls : sansDoubles(dans.concat(dehors), limit);
    /* Pas de troisieme groupe ici : le sauvetage a le droit de
       rejouer le titre qui a rempli la piste il y a une heure. */
  }
  return sansDoubles(classes, limit);
}

/* ============================================================
   Correspondance floue.

   Trois sources ecrivent mal, et pour trois raisons differentes :
     — les tags d'une bibliotheque, remplis a la main depuis vingt ans
       (« 03_daft_punk-get_lucky_(320kbps).mp3 »)
     — une playlist client, copiee d'une plateforme a une autre
     — un invite qui tape sur son telephone, sans accent, avec des
       fautes, et souvent dans le desordre (« sweet dreems eurythmic »)

   Un seul indice ne suffit pas. On en combine trois : la proximite
   des lettres, la part des mots de la requete qu'on retrouve, et
   l'inclusion pure. Le meilleur des trois gagne.
   ============================================================ */

/* Le bruit qu'on trouve dans les noms de fichiers et les titres
   recopies : mentions de plateforme, qualite, numero de piste. */
const BRUIT = [
  /\b(official|officiel)\s*(music\s*)?(video|audio|lyric[s]?|clip)\b/g,
  /\b(hd|hq|4k|1080p|720p|320\s*kbps|320|128\s*kbps|full\s*album)\b/g,
  /\b(lyrics?|paroles|audio only|visualizer|s[eé]ance)\b/g,
  /\bwww\.[a-z0-9.-]+\b/g, /\b[a-z0-9-]+\.(com|net|fr|org)\b/g,
  /\.(mp3|wav|aiff?|flac|m4a|ogg|aac)\b/g
];

/* ------------------------------------------------------------
   TOUTES LES ECRITURES.

   La mise a plat ne gardait que a-z et 0-9. Audit du 5 octobre
   2026 : « Khaled - عبد القادر » devenait « khaled », et tous les
   titres de Khaled ressemblaient alors a 1,00 — le widget affichait
   un AUTRE morceau, et les propositions partaient de lui. Un titre
   entierement cyrillique devenait vide : « hors bibliotheque » alors
   qu'il y etait. Voir build/test-alphabets.js.

   On garde donc toute lettre, tout chiffre et toute marque qui fait
   partie d'une lettre (les voyelles du hindi, du thai). On retire
   seulement ce qui varie d'une saisie a l'autre pour un meme mot :
   les accents latins, grecs et cyrilliques, les voyelles ecrites de
   l'arabe et de l'hebreu (presentes dans un tag, absentes dans
   l'autre), le tatweel. NFKD ramene les formes de compatibilite
   (pleine chasse japonaise, ligatures) ; NFC recompose a la fin le
   coreen et les kana qu'un nom de fichier macOS livre decomposes.

   Les lettres latines qui ne se decomposent pas — ø æ œ ß ł đ ı þ ð
   — sont repliees a la main, comme dans aPlatUnicode : sans quoi
   « Røyksopp » devenait « r yksopp » et « MO » ne trouvait plus « MØ ».
   ------------------------------------------------------------ */
const REPLIS = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ı': 'i', 'þ': 'th', 'ð': 'd' };
const A_REPLIER = /[øæœßłđıþð]/g;
const VARIANTES = /[̀-֑ͯ-ׇֽֿׁׂׅׄؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g;
function normalize(s) {
  let t = String(s || '').toLowerCase()
    .normalize('NFKD').replace(VARIANTES, '')     /* accents, harakat, niqqud */
    .replace(A_REPLIER, c => REPLIS[c])
    /* « 03. », « 03 - », et « 03_ » des noms de fichier : le numero de
       piste en tete. Le souligne est lu AVANT d'etre change en espace,
       sinon « 03_Daft_Punk » gardait son « 03 » — et « 7 Rings » ou
       « 99 Luftballons », sans separateur, gardent le leur. */
    .replace(/^\s*\d{1,3}\s*[-.)_]\s*/, ' ')
    .replace(/[_–—]/g, ' ');                    /* tirets longs, underscores */
  for (const r of BRUIT) t = t.replace(r, ' ');
  return t
    .replace(/\b(feat|ft|featuring|avec|with)\b\.?/g, ' ')
    .replace(/\((original|extended|radio|club|edit|mix|remix|version|instrumental)[^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC');
}

/* ------------------------------------------------------------
   La recherche, sans refaire cent mille fois le meme calcul.

   Banc de robustesse, 27 septembre 2026, sur 50 000 titres : un
   texte de deck dont un mot est tres courant (« the », « la »,
   « love », ou un nom d'artiste present partout) fait entrer des
   dizaines de milliers de candidats par l'index. Chacun etait
   compare en refabriquant, pour CHACUNE de ses trois formes, les
   bigrammes de la requete, la liste de ses mots, et les bigrammes
   de chaque paire de mots proches — des chaines decoupees par
   millions. Mesure : 0,8 seconde par annonce du logiciel, dans le
   processus principal, donc widget et deck figes d'autant.

   Le calcul est le meme, a l'identique ; il n'est simplement plus
   refait. La requete est preparee une fois ; les bigrammes sont des
   nombres (deux codes de caractere) au lieu de sous-chaines ; ceux
   d'un mot sont gardes, puisqu'une bibliotheque reutilise sans
   cesse les memes mots.
   ------------------------------------------------------------ */
function bigrams(s) {
  const out = new Set();
  for (let i = 0; i < s.length - 1; i++) out.add(s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1));
  return out;
}
function diceEns(A, B) {
  if (!A.size || !B.size) return 0;
  let inter = 0;
  const petit = A.size <= B.size ? A : B, grand = petit === A ? B : A;
  for (const g of petit) if (grand.has(g)) inter++;
  return (2 * inter) / (A.size + B.size);
}
function dice(a, b) {
  return diceEns(bigrams(a), bigrams(b));
}
/* Les bigrammes d'un mot, gardes : borne large, jamais d'echec. */
const BIG_MOTS = new Map();
function bigMot(w) {
  let b = BIG_MOTS.get(w);
  if (!b) {
    b = bigrams(w);
    if (BIG_MOTS.size >= 60000) BIG_MOTS.clear();
    BIG_MOTS.set(w, b);
  }
  return b;
}

/* Deux mots se ressemblent-ils assez ? On accepte le prefixe (« eurythmic »
   pour « eurythmics ») et la faute de frappe (« dreems » pour « dreams »). */
function motProche(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (Math.abs(a.length - b.length) <= 2 && Math.min(a.length, b.length) >= 4)
    return diceEns(bigMot(a), bigMot(b)) >= 0.72;
  return false;
}

const motsUtiles = s => s.split(' ').filter(w => w.length > 1);

/* Quelle part des mots tapes retrouve-t-on dans le titre ?
   C'est l'indice qui sauve « sweet dreams eurythmics » face a
   « Eurythmics - Sweet Dreams (Are Made of This) » : l'ordre ne
   compte pas, les mots en trop du titre ne penalisent pas. */
function partMots(A, B) {
  if (!A.length || !B.length) return 0;
  let trouves = 0;
  for (const a of A) if (B.some(b => motProche(a, b))) trouves++;
  return trouves / A.length;
}
function partDesMots(q, cible) {
  return partMots(motsUtiles(q), motsUtiles(cible));
}

/** La requete, preparee une fois pour toute la bibliotheque. */
function preparer(q, texte) {
  /* le noyau : le texte sans ses parentheses, featurings et mentions
     de version — voir noteDe() */
  const N = texte == null ? q : (normalize(noyau(texte)) || q);
  return { q: q, A: bigrams(q), T: bigTries(q), mots: motsUtiles(q), noyau: N };
}

/* ------------------------------------------------------------
   LES BIGRAMMES, TRIES ET GARDES SUR LE MORCEAU.

   Reconnaitre le deck recalculait trois ensembles de bigrammes par
   morceau candidat, a chaque morceau charge : sur 50 000 titres et
   une requete faite de mots courants (« The Love Club - The Night
   Is Young »), 190 ms sur une machine rapide, 250 a 310 ms sur les
   machines Windows et Mac de la CI — la ou un portable de DJ se
   situe.

   Les formes d'un morceau ne changent pas : leurs bigrammes non
   plus. On les garde une fois, sous forme de tableau d'entiers trie
   (4 octets par bigramme, pas un Set de plusieurs centaines d'octets),
   et l'intersection devient une fusion de deux listes triees. Le
   resultat est exactement le meme que diceEns sur des ensembles :
   memes bigrammes uniques, meme formule.
   ------------------------------------------------------------ */
function bigTries(s) {
  const n = s.length - 1;
  if (n < 1) return new Uint32Array(0);
  const a = new Uint32Array(n);
  /* Tri par insertion : sur les quelques dizaines de bigrammes d'un
     titre, il bat le tri natif des tableaux types, dont l'appel coute
     plus que le tri lui-meme. Au-dela, il devient quadratique : le
     « sort » qui le suivait arrivait APRES coup et ne protegeait de
     rien — 288 ms pour un titre de 20 000 caracteres, sur le fil du
     widget (audit du 5 octobre 2026). Les longs passent donc
     directement par le tri natif. */
  if (n > 64) {
    for (let i = 0; i < n; i++) a[i] = s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1);
    a.sort();
  } else {
    for (let i = 0; i < n; i++) {
      const v = s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1);
      let j = i - 1;
      while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
      a[j + 1] = v;
    }
  }
  let k = 0;
  for (let i = 0; i < n; i++) if (i === 0 || a[i] !== a[i - 1]) a[k++] = a[i];
  return k === n ? a : a.slice(0, k);
}
function diceTries(A, B) {
  const na = A.length, nb = B.length;
  if (!na || !nb) return 0;
  let i = 0, j = 0, inter = 0;
  while (i < na && j < nb) {
    const x = A[i], y = B[j];
    if (x === y) { inter++; i++; j++; } else if (x < y) i++; else j++;
  }
  return (2 * inter) / (na + nb);
}
const TRIES_VIDES = [new Uint32Array(0), new Uint32Array(0), new Uint32Array(0)];
/* Prechauffer une tranche de la bibliotheque : main.js l'appelle par
   petits morceaux quand la bibliotheque arrive, pour que la premiere
   reconnaissance du deck et la premiere recherche d'un invite ne
   paient pas ce calcul. Rend l'indice ou reprendre. */
function prechauffer(library, debut, n) {
  if (!Array.isArray(library)) return 0;
  const fin = Math.min(library.length, (debut | 0) + (n || 2000));
  for (let i = debut | 0; i < fin; i++) triesDe(library[i]);
  return fin;
}
function triesDe(t) {
  if (!t || typeof t !== 'object') return TRIES_VIDES;
  if (t._b) return t._b;
  const f = formesDe(t);
  const b = [bigTries(f[0]), bigTries(f[1]), bigTries(f[2])];
  Object.defineProperty(t, '_b', { value: b, enumerable: false, writable: true });
  return b;
}

/* « plafond » : dans match(), seul compte de battre la meilleure note
   deja vue. Quand meme un accord parfait des mots ne suffirait pas, on
   ne les compte pas — la note rendue est alors inferieure a ce
   plafond, et le resultat final est exactement le meme. */
function combineP(P, cible, plafond, tries, sansInclusion) {
  /* ------------------------------------------------------------
     Rien ne ressemble a tout.

     Un titre fait seulement d'emoji ou de symboles se met a plat en
     chaine VIDE (avant le 5 octobre 2026, un titre cyrillique ou
     arabe aussi). Or
     « q.includes('') » est toujours vrai : ce morceau recevait 0,86
     face a N'IMPORTE QUELLE requete, au-dessus du seuil de 0,58 et
     meme du rapprochement franc qui dispense de verifier l'artiste.
     Un titre inconnu annonce par le logiciel etait donc reconnu
     comme ce morceau-la, et toutes les suggestions partaient de lui.
     Une chaine vide ne ressemble a rien.
     ------------------------------------------------------------ */
  if (!P.q || !cible) return 0;
  /* 1 est reserve au texte qui EST le morceau. Les bigrammes sont un
     ENSEMBLE : « paradise golden echo » et « paradise golden golden
     echo » ont exactement les memes, donc 1 aussi — et a egalite, le
     premier de la bibliotheque gagnait, juste ou pas. */
  if (cible === P.q) return 1;
  const d = tries && P.T ? diceTries(P.T, tries) : diceEns(P.A, bigrams(cible));
  /* inclusion franche : la requete est le titre, ou l'inverse */
  if (cible.includes(P.q) || (!sansInclusion && P.q.includes(cible))) return Math.min(0.999, 0.86 + 0.14 * d);
  if (plafond != null && Math.max(d, 0.42 * d + 0.58) <= plafond) return d;
  const t = partMots(P.mots, motsUtiles(cible));
  return Math.min(0.999, Math.max(d, 0.42 * d + 0.58 * t));
}
function combine(q, cible) {
  return combineP(preparer(q), cible);
}

/* ------------------------------------------------------------
   Les formes mises a plat, gardees sur le morceau.

   normalize() applique cinq expressions regulieres et une
   decomposition Unicode. Le faire trois fois par morceau et par
   frappe de clavier, sur trente mille morceaux, coutait une
   seconde par lettre tapee : un invite qui ecrit « stromae » sur
   son telephone attendait sept secondes.

   Ces trois formes ne dependent que du titre et de l'artiste. On
   les calcule une fois, on les garde, et la recherche redevient
   instantanee.
   ------------------------------------------------------------ */
const FORMES_VIDES = ['', '', ''];
function formesDe(t) {
  if (!t || typeof t !== 'object') return FORMES_VIDES;   /* un trou dans la bibliotheque */
  if (t._n) return t._n;
  const artist = t.artist || '', title = t.title || '';
  const n = [
    normalize(artist + ' ' + title),
    normalize(title + ' ' + artist),
    normalize(title)
  ];
  Object.defineProperty(t, '_n', { value: n, enumerable: false, writable: true });
  return n;
}
/* L'artiste seul, mis a plat — calcule a la demande : il ne sert
   qu'a verifier ce qui entoure un titre reconnu seul, c'est-a-dire
   pour une poignee de candidats, pas pour toute la bibliotheque. */
function artisteDe(t) {
  if (!t || typeof t !== 'object') return '';
  if (t._na !== undefined) return t._na;
  const a = normalize(t.artist || '');
  try { Object.defineProperty(t, '_na', { value: a, enumerable: false, writable: true }); } catch (e) {}
  return a;
}

/* ------------------------------------------------------------
   L'index de recherche.

   Comparer une requete a trente mille morceaux demande quatre-
   vingt-dix mille comparaisons de bigrammes : sept cents
   millisecondes, a chaque lettre tapee par un invite. Inutilisable
   sur un telephone.

   Or un morceau ne peut atteindre le seuil que s'il partage au
   moins un mot avec la requete — ou un debut de mot, pour survivre
   aux fautes de frappe. On construit donc, une fois par
   bibliotheque, un index des mots et des debuts de mots ; la
   requete n'est comparee qu'aux morceaux qui en partagent un.

   Le debut de mot est a trois lettres : « dreems » et « dreams »
   partagent « dre », « eurythmic » et « eurythmics » partagent
   « eur ». C'est ce qui garde la tolerance aux fautes tout en
   ecartant les vingt-neuf mille morceaux sans rapport.

   L'index est attache a la bibliotheque par une WeakMap : quand
   elle est remplacee, il disparait avec elle.
   ------------------------------------------------------------ */
const INDEX = new WeakMap();

/* Les mots d'au moins deux lettres — et les sigles. « Y.M.C.A. » se
   met a plat en « y m c a » : quatre lettres seules, qui n'entraient
   pas dans l'index. Le morceau n'etait retrouve que par le balayage
   de secours, c'est-a-dire jamais des qu'un AUTRE mot du texte
   trouvait un candidat (« 1978 » et « Remplissage 197 »). Une suite
   de lettres seules forme donc aussi un mot : « ymca ». */
function motsDe(s) {
  const out = [];
  let sigle = '';
  for (const m of String(s || '').split(' ')) {
    if (m.length >= 2) { out.push(m); if (sigle.length >= 2) out.push(sigle); sigle = ''; }
    else if (m.length === 1) sigle += m;
  }
  if (sigle.length >= 2) out.push(sigle);
  return out;
}

/* Les ecritures sans espaces entre les mots : han, kana, thai, lao,
   khmer, birman. Le coreen, lui, espace ses mots. */
const SANS_ESPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
function pairesDe(m) {
  const out = new Set();
  for (let i = 0; i + 1 < m.length; i++) out.add(m.slice(i, i + 2));
  return out;
}

function indexDe(library) {
  let ix = INDEX.get(library);
  if (ix && ix.n === library.length) return ix;
  const mots = new Map(), debuts = new Map();
  const ajoute = (carte, cle, i) => {
    let s = carte.get(cle);
    if (!s) { s = []; carte.set(cle, s); }
    if (s[s.length - 1] !== i) s.push(i);
  };
  for (let i = 0; i < library.length; i++) {
    const f = formesDe(library[i]);
    for (const m of motsDe(f[0])) {
      ajoute(mots, m, i);
      if (m.length >= 3) ajoute(debuts, m.slice(0, 3), i);
      /* Le japonais, le chinois et le thai n'ecrivent pas d'espaces :
         un titre entier est un seul « mot », et l'invite qui tape un
         bout du titre ne partageait ni le mot ni son debut. On range
         donc chaque paire de signes de ces ecritures (cle de deux
         caracteres : elle ne croise jamais un debut, qui en a trois). */
      if (SANS_ESPACES.test(m)) for (const p of pairesDe(m)) ajoute(debuts, p, i);
    }
  }
  ix = { mots, debuts, n: library.length };
  INDEX.set(library, ix);
  /* Les bigrammes tries se calculent ensuite en fond, par tranches de
     deux mille titres, entre deux evenements : la premiere
     reconnaissance du deck ne les paie pas, et le fil principal
     n'est jamais bloque plus de quelques millisecondes. */
  if (typeof setImmediate === 'function') {
    const tranche = (i) => {
      if (INDEX.get(library) !== ix) return;       /* bibliotheque remplacee entre-temps */
      const j = prechauffer(library, i, 2000);
      if (j < library.length) { const h = setImmediate(() => tranche(j)); if (h && h.unref) h.unref(); }
    };
    const h = setImmediate(() => tranche(0));
    if (h && h.unref) h.unref();
  }
  return ix;
}

/** Les morceaux qui valent la peine d'etre compares a cette requete. */
function candidats(q, library) {
  const ix = indexDe(library);
  const vus = new Set();
  for (const m of motsDe(q)) {
    const exact = ix.mots.get(m);
    if (exact) for (const i of exact) vus.add(i);
    if (m.length >= 3) {
      const pre = ix.debuts.get(m.slice(0, 3));
      if (pre) for (const i of pre) vus.add(i);
    }
    if (SANS_ESPACES.test(m)) {
      for (const p of pairesDe(m)) {
        const l = ix.debuts.get(p);
        if (l) for (const i of l) vus.add(i);
      }
    }
  }
  /* Filet : quand l'index ne propose rien — mots colles
     (« djpaxel »), faute sur les trois premieres lettres — on
     repasse sur la bibliotheque. C'est lent, mais ca n'arrive que
     sur une requete qui n'aurait rien donne du tout, et une demi-
     seconde d'attente vaut mieux qu'un « aucun resultat » alors
     que le morceau est la.

     Borne, en revanche. Ce filet est atteignable depuis la page
     des invites, qui tourne dans le processus principal : sur
     30 000 titres, un balayage complet gelait le widget et la
     detection du deck pendant plusieurs secondes. Six mille
     comparaisons coutent une cinquantaine de millisecondes et
     retrouvent le morceau dans la quasi-totalite des cas. */
  if (!vus.size) {
    const plafond = Math.min(library.length, 6000);
    for (let i = 0; i < plafond; i++) vus.add(i);
  }
  return vus;
}

/* ------------------------------------------------------------
   LE TITRE SEUL NE SUFFIT PAS QUAND LE TEXTE NOMME QUELQU'UN D'AUTRE.

   Audit du 5 octobre 2026, present depuis toujours. La troisieme
   forme d'un morceau est son titre seul ; un texte qui la CONTIENT
   recevait l'inclusion franche (0,86 et plus), au-dessus du seuil
   ET du garde-fou de l'artiste. Avec « Adele - Hello » en
   bibliotheque, le deck qui annonce « Lionel Richie - Hello » —
   absent — affichait Adele ; « Arcade Fire - Wake Up » devenait
   « Kasabian - Fire », « Whitney Houston - I Will Always Love You »
   devenait « Lana Del Rey - Love ». Une liste de client « Lionel
   Richie Hello » se croyait servie. Love, Home, Fire, Intro, Hello :
   les titres d'un mot sont partout, et ils attrapaient tout.

   L'inclusion du titre seul n'est donc accordee que si ce qui
   l'entoure dans le texte s'explique : rien d'autre, l'artiste du
   morceau, ou un faux artiste (« Compilation Disco 1978 »,
   « Various Artists »). Sinon le titre est note comme les autres
   mots — un indice, pas une preuve.

   LE MEME PIEGE, AVEC L'ARTISTE.

   « Сплин - ночь песня дождь » contient mot pour mot « Сплин - ночь »,
   autre chanson du meme groupe : l'inclusion franche la reconnaissait.
   Des mots EN PLUS du titre font un autre titre. Ce qui n'en fait
   pas un, c'est ce que les logiciels ajoutent autour : une
   parenthese (« (Alive 2007) », « (Skrillex Remix) »), un crochet,
   un featuring, un « - Radio Edit ». On calcule donc le NOYAU du
   texte annonce, sans ces ajouts : si le noyau porte le morceau ET
   d'autres mots, l'inclusion n'est pas franche.
   ------------------------------------------------------------ */
const PSEUDO_ARTISTE = /(^| )(various artists|various|va|compilation|compil|best of|greatest hits|top \d+|vol \d+|volume \d+|cd \d+|disc \d+|unknown artist|artiste inconnu|artistes divers|playlist|megamix)( |$)/;
const SUFFIXE_VERSION = /\s[-–—]\s*(?:radio|extended|club|original|edit|mix|remix|version|remaster(?:ed)?|\d{4}\s*remaster(?:ed)?|live|clean|dirty|explicit|instrumental|acoustic|acapella|intro|outro|short)\b.*$/i;
/** Le texte sans ce que les logiciels ajoutent autour du titre. */
function noyau(texte) {
  return String(texte || '')
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/\s(?:feat\.?|ft\.?|featuring)\s[^-–—]*/gi, ' ')
    .replace(SUFFIXE_VERSION, ' ');
}
const contientMot = (s, m) => (' ' + s + ' ').includes(' ' + m + ' ');
/* Ce qui reste autour du titre ressemble-t-il a l'artiste ? Assez
   pour le nommer, pas seulement quelques lettres en commun : la
   moitie des mots ne suffit pas (« Kırmızı Ses » / « ses »). */
function entourageOk(q, titre, artiste) {
  const reste = (' ' + q + ' ').replace(' ' + titre + ' ', ' ').replace(/\s+/g, ' ').trim();
  if (!reste || !artiste) return true;
  if (PSEUDO_ARTISTE.test(reste)) return true;
  return dice(reste, artiste) >= 0.6 || partDesMots(reste, artiste) >= 0.75;
}
function noteDe(P, t, plafond) {
  const f = formesDe(t), b = triesDe(t);
  const N = P.noyau || P.q;
  /* artiste + titre, dans un ordre ou dans l'autre : franche, sauf si
     le noyau du texte porte d'autres mots */
  const enPlus = x => x && N.length > x.length && contientMot(N, x);
  const s = Math.max(combineP(P, f[0], plafond, b[0], enPlus(f[0])),
                     combineP(P, f[1], plafond, b[1], enPlus(f[1])));
  /* le titre seul : il doit etre un mot du texte (« voyage » n'est pas
     annonce par « les voyageurs »), et ce qui l'entoure doit
     s'expliquer. Quand l'artiste contient lui-meme le titre
     (« Kırmızı Ses - Kırmızı »), le titre doit figurer une deuxieme
     fois : la premiere, c'est l'artiste. */
  let sansInclusion = false;
  if (f[2] && P.q.length > f[2].length && P.q.includes(f[2])) {
    const art = artisteDe(t);
    const fois = (' ' + N + ' ').split(' ' + f[2] + ' ').length - 1;
    const besoin = art && contientMot(art, f[2]) ? 2 : 1;
    sansInclusion = fois < besoin || !entourageOk(N, f[2], art);
  }
  return Math.max(s, combineP(P, f[2], plafond, b[2], sansInclusion));
}

/**
 * Retrouve un morceau depuis un texte approximatif.
 * @param {string} text  ce qui a ete tape, scrape ou colle
 * @param {Array} library
 * @param {number} threshold  0.58 par defaut ; 0.5 pour les invites
 */
/* ------------------------------------------------------------
   « Queen - Dancing in the Street » ne doit pas devenir ABBA.

   Mesure : sur une bibliotheque ou « Dancing in the Street »
   n'existe pas, ce texte se rapprochait de « Dancing Queen »
   d'ABBA avec 0,63 — au-dessus du seuil de 0,58. Le widget
   affichait donc le mauvais morceau, et TOUTES les propositions
   qui suivaient partaient d'une base fausse. C'est la pire des
   deux erreurs possibles : ne rien reconnaitre se voit, reconnaitre
   a tort ne se voit pas.

   Les mots se recouvraient parce qu'ils sont les memes — « queen »,
   « dancing » — mais l'ARTISTE annonce, lui, ne ressemblait a rien
   de ce que porte le candidat. Quand le logiciel prend la peine
   d'annoncer « artiste - titre », cette moitie-la est une
   information, et on s'en sert.

   Le garde-fou ne s'applique jamais aux rapprochements francs :
   au-dessus de 0,85, le titre parle assez fort tout seul. C'est ce
   qui laisse passer « Compilation Disco 1978 - Y.M.C.A. » (0,91),
   ou la partie gauche n'est pas un artiste du tout.
   ------------------------------------------------------------ */
const FRANC = 0.85, ACCORD_MINI = 0.2;

function accordArtiste(text, cible, note) {
  if (note >= FRANC) return true;
  const i = String(text).indexOf(' - ');
  if (i <= 0) return true;                       /* aucun artiste annonce */
  const annonce = normalize(text.slice(0, i));
  const sien = normalize(cible && cible.artist);
  if (!annonce || !sien) return true;            /* rien a comparer */
  /* Les lettres en commun comptent a partir de 0,3 : a 0,2, deux noms
     sans rapport (« Arcade Fire » / « Artiste de Animals », 0,23) se
     ressemblaient deja. « P!nk » / « Pink » (0,33) passe toujours. */
  return dice(annonce, sien) >= 0.3 || partDesMots(annonce, sien) >= ACCORD_MINI;
}

/* ------------------------------------------------------------
   Et l'autre moitie : le TITRE annonce doit ressembler a quelque
   chose.

   Audit du 5 octobre 2026. « Khaled - وهران », absent de la
   bibliotheque, se rapprochait de « Khaled - ديدي » a 0,60 : tout
   le score venait de l'artiste, le titre ne partageait pas une
   lettre. Le meme defaut vit en latin, a quelques centiemes du
   seuil : un nom d'artiste long et un titre court suffisent. Un
   artiste qui colle ne dit pas QUEL morceau tourne.

   Sauf rapprochement exact, on demande donc qu'une des deux moities
   du texte — le titre peut etre a gauche ou a droite selon le
   logiciel — DESIGNE le titre du candidat, une fois retire de part
   et d'autre ce que les logiciels ajoutent (parentheses, crochets,
   featuring, « - Radio Edit ») :
     — soit la meme chose autrement ecrite (lettres a 0,8 et plus) ;
     — soit les memes mots, aux trois quarts au moins DANS LES DEUX
       SENS.
   Partager UN mot ne suffit pas : « Daft Punk - One More Night »
   n'est pas « One More Time », et un titre qui en contient un autre
   plus des mots a lui (« Paradise Stranger » / « Paradise ») est un
   autre titre.
   ------------------------------------------------------------ */
function accordTitre(text, cible, note) {
  if (note >= 1) return true;                    /* le texte EST le morceau */
  const s = String(text);
  const i = s.indexOf(' - ');
  if (i <= 0) return true;                       /* rien d'annonce a part */
  const brut = cible && cible.title;
  const titre = normalize(noyau(brut)) || normalize(brut);
  if (!titre) return true;
  const motsT = motsUtiles(titre);
  const designe = x => {
    if (!x) return false;
    if (dice(x, titre) >= 0.8) return true;
    const mx = motsUtiles(x);
    return Math.min(partMots(mx, motsT), partMots(motsT, mx)) >= 0.75;
  };
  const cote = p => normalize(noyau(p)) || normalize(p);
  return designe(cote(s.slice(0, i))) || designe(cote(s.slice(i + 3)));
}

function match(text, library, threshold) {
  threshold = threshold == null ? 0.58 : threshold;
  const q = normalize(text);
  if (q.length < 3 || !Array.isArray(library)) return null;
  let best = null, bestScore = 0;
  const P = preparer(q, text);
  /* Le noyau du texte, note aussi : « 아이유 feat. Quelqu'un - 밤 »
     n'avait plus de mot assez long pour etre retrouve — le titre d'un
     signe se perdait derriere le featuring. Sans ses ajouts, le texte
     EST le morceau. */
  const Pn = P.noyau !== q && P.noyau.length >= 2 ? preparer(P.noyau) : null;
  const vus = candidats(q, library);
  if (Pn) for (const i of candidats(Pn.q, library)) vus.add(i);
  for (const i of vus) {
    if (!library[i]) continue;
    let sc = noteDe(P, library[i], bestScore);
    if (Pn) sc = Math.max(sc, noteDe(Pn, library[i], bestScore));
    if (sc > bestScore) { bestScore = sc; best = library[i]; }
  }
  if (bestScore < threshold) return null;
  if (!accordArtiste(text, best, bestScore)) return null;
  if (!accordTitre(text, best, bestScore)) return null;
  return { track: best, score: bestScore };
}

/** Les n meilleurs, pour proposer un choix plutot qu'imposer une reponse. */
function search(text, library, limit, threshold) {
  const q = normalize(text);
  if (q.length < 2 || !Array.isArray(library)) return [];
  const seuil = threshold == null ? 0.34 : threshold;
  const k = borneLimite(limit, 8);
  const out = [];
  const P = preparer(q, text);
  /* Les k meilleures notes vues jusqu'ici, de la plus haute a la plus
     basse. Un candidat qui ne peut pas depasser la k-ieme n'entrera
     pas dans la liste rendue : a egalite, le tri stable le place
     derriere celui qui etait la avant lui. On lui epargne donc le
     comptage des mots (voir combineP) — la liste rendue est la meme. */
  const top = [];
  for (const i of candidats(q, library)) {
    if (!library[i]) continue;
    const plafond = top.length >= k ? top[k - 1] : null;
    const sc = noteDe(P, library[i], plafond);
    if (sc < seuil) continue;
    if (plafond != null && sc <= plafond) continue;       /* ne peut pas entrer */
    out.push({ track: library[i], score: sc });
    let j = Math.min(top.length, k - 1);
    top[j] = sc;
    while (j > 0 && top[j - 1] < sc) { top[j] = top[j - 1]; top[j - 1] = sc; j--; }
    if (top.length > k) top.length = k;
  }
  return out.sort((a, b) => b.score - a.score).slice(0, k);
}

module.exports = { camelot, harmScore, tempoScore, energyScore, timbreScore, crowdScore,
                   PAS,
                   doubleAdmis, plancher, parente,
                   transitionOf, suggest, keyOf, normalize, match, search, dice, combine,
                   mixPlan, rescue, mmss, memoireDe, penaliteVariete, passeLeCrible, genres, bulle,
                   accordArtiste, partDesMots,
                   epoque, affinites, formesDe,
                   chansonDe, memeChanson, tempoOk, cleOk, nombre, popDe, timbreOk, prechauffer };
