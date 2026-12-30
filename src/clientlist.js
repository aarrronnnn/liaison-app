'use strict';
/* ============================================================
   Liaison — les listes du client.

   Deux listes, deux effets opposes :
     a passer  — le titre est joue, et son genre tire l'ADN de la soiree
     a eviter  — le titre ne remonte jamais, quoi qu'en dise le moteur

   Trois facons de les remplir, de la plus simple a la plus complete :
     1. du texte colle           « Daft Punk - Get Lucky », une ligne par titre
     2. un CSV                   celui d'Exportify, ou n'importe quel export
     3. une playlist Spotify     si le DJ a colle ses identifiants d'app

   Les deux premieres marchent hors ligne et sans compte. La troisieme
   demande un identifiant gratuit chez Spotify : c'est le seul moyen
   honnete de lire une playlist, il n'existe pas d'acces anonyme.
   ============================================================ */
const https = require('https');

/* ---------- lecture d'une liste collee ---------- */

/* Sépare « Artiste - Titre » sans casser les titres qui contiennent
   eux-memes un tiret (« Sweet Dreams - Radio Edit »). On coupe au
   premier separateur entoure d'espaces, le seul qui soit fiable. */
function splitPair(line) {
  const m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (!m) return { artist: '', title: line.trim() };
  return { artist: m[1].trim(), title: m[2].trim() };
}

function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

function fromCSV(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return null;
  const head = rows[0].map(h => h.trim().toLowerCase());
  const find = names => head.findIndex(h => names.some(n => h === n || h.includes(n)));
  const ti = find(['track name', 'titre', 'title', 'track', 'nom']);
  const ai = find(['artist name', 'artist name(s)', 'artiste', 'artist', 'artistes']);
  if (ti < 0) return null;
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const title = (rows[i][ti] || '').trim();
    if (!title) continue;
    const artist = ai >= 0 ? (rows[i][ai] || '').trim().split(/\s*,\s*/)[0] : '';
    out.push({ artist: artist, title: title });
  }
  return out.length ? out : null;
}

/* ---------- le message du client, tel qu'il l'a envoye ----------

   Les maries n'envoient pas un CSV. Ils envoient un message : « A passer
   absolument : », douze titres, « Surtout pas : », quatre titres, avec
   des puces, des liens et l'heure de WhatsApp devant chaque ligne. Le
   DJ recopiait ca a la main, en deux fois. */

const NON = "do not play|don'?t play|dnp|not to play|no[- ]?play|never play|ne (?:pas|jamais) (?:passer|jouer|mettre)|(?:a|à) (?:eviter|éviter|bannir)|(?:surtout|jamais) pas|surtout pas|on ne veut pas|pas envie d'entendre|interdits?|liste noire|black ?list|da evitare|non (?:mettere|suonare|passare)|assolutamente no|vietat[ei]|no (?:poner|pinchar|tocar)|(?:para )?evitar|prohibid[oa]s?|n[aã]o (?:tocar|passar|p[oô]r)|proibid[oa]s?|nicht spielen|auf keinen fall|bitte nicht|no[- ]?gos?|niet (?:draaien|spelen)|zeker niet|verboden|vermijden";
const OUI = "must[- ]?(?:play|have)s?|please play|to play|play ?list|requests?|(?:a|à) (?:passer|jouer|mettre)(?: absolument)?|absolument|incontournables?|indispensables?|on (?:adore|veut|aime)|nos (?:titres|morceaux|chansons)|da (?:mettere|suonare|passare)|irrinunciabili|assolutamente s[iì]|para (?:poner|pinchar|tocar)|imprescindibles|obrigat[oó]ri[oa]s|unbedingt(?: spielen)?|w[uü]nsche|muss(?: laufen)?|zeker (?:draaien|wel)|verplicht|draaien";
/* Mots qui peuvent entourer la consigne sans en faire un titre. */
const HABIT = "(?:les?|la|the|i|il|lo|los|las|die|der|das|de|het|os|as|our|your|nos|notre|liste?|lista|liste des|songs?|tracks?|titres?|morceaux|chansons?|musiques?|music|canzoni|brani|canciones|temas|m[uú]sicas?|lieder|songs|nummers|muziek|please|merci|svp|absolutely|to|:)";
const SEUL = r => new RegExp('^(?:' + HABIT + '\\s+)*(?:' + r + ')(?:\\s+' + HABIT + ')*\\s*[:!.]*$', 'i');
const DEDANS = r => new RegExp("(?:^|[\\s('\u2019])(?:" + r + ")(?=$|[\\s:!.,)])", 'i');
const NON_SEUL = SEUL(NON), OUI_SEUL = SEUL(OUI), NON_DEDANS = DEDANS(NON), OUI_DEDANS = DEDANS(OUI);
/* « Premiere danse : Perfect - Ed Sheeran » : le moment n'est pas le titre. */
const MOMENT = /^[^:]{0,40}(?:danse|dan[cç]a|dance|ballo|baile|tanz|dans\b|entr[ée]e|entrance|entrata|entrada|einzug|intocht|g[âa]teau|cake|torta|tarta|kuchen|taart|bolo|bouquet|cocktail|ap[ée]ro|ceremon|c[ée]r[ée]mon|cerimon|trauung|slow|last song|derni[èe]re chanson|fin de soir)[^:]{0,20}:\s+(?=\S)/i;

function nettoyerLigne(l) {
  return l
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    /* « [12/08/2026, 21:04] Marie : » et « 12/08/2026, 21:04 - Marie : » */
    .replace(/^\[?\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[ap]\.?m\.?)?\]?\s*(?:[-–]\s*)?[^:]{1,40}:\s*/i, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^\s*(?:\d{1,3}\s*[.)]|[-–—•·*▪◦‣>+]|[\u2600-\u27bf]\ufe0f?|[\ud83c-\ud83e][\udc00-\udfff]\ufe0f?)+\s+/, '')
    .replace(/\s*[([]?\b\d{1,2}:[0-5]\d\b[)\]]?\s*$/, '')
    .trim();
}

/**
 * Lit un message entier et le range dans les deux listes.
 * @param {string} text
 * @param {'wanted'|'banned'} cote ou vont les titres tant qu'aucune consigne n'est lue
 */
function parseMessage(text, cote) {
  const depart = cote === 'banned' ? 'banned' : 'wanted';
  const raw = String(text || '').trim();
  const out = { wanted: [], banned: [], consignes: 0 };
  if (!raw) return out;
  const csv = /[,;\t]/.test(raw) ? fromCSV(raw) : null;
  if (csv) { out[depart] = dedupe(csv); return out; }

  let ici = depart;
  for (const brute of raw.split(/\r?\n/)) {
    const l = nettoyerLigne(brute);
    if (!l) continue;
    const dp = l.indexOf(':');
    const avant = dp > 0 ? l.slice(0, dp).trim() : '', apres = dp > 0 ? l.slice(dp + 1).trim() : '';

    /* une consigne seule sur sa ligne */
    if (NON_SEUL.test(l) || (dp > 0 && !apres && NON_DEDANS.test(avant))) { ici = 'banned'; out.consignes++; continue; }
    if (OUI_SEUL.test(l) || (dp > 0 && !apres && OUI_DEDANS.test(avant))) { ici = 'wanted'; out.consignes++; continue; }
    /* une consigne suivie de ses titres : « Surtout pas : Macarena, YMCA » */
    if (dp > 0 && dp < 50 && apres && !/\s[-–—]\s/.test(avant)) {
      const non = NON_SEUL.test(avant), oui = !non && OUI_SEUL.test(avant);
      if (non || oui) {
        ici = non ? 'banned' : 'wanted'; out.consignes++;
        for (const t of apres.split(/\s*[;,]\s+|\s+\/\s+/)) if (t.trim()) out[ici].push(splitPair(t.trim()));
        continue;
      }
    }
    /* un intertitre quelconque (« Cocktail : ») : retour a la liste choisie */
    if (/:$/.test(l)) { ici = depart; continue; }
    const p = splitPair(l.replace(MOMENT, ''));
    if (p.title) out[ici].push(p);
  }
  out.wanted = dedupe(out.wanted); out.banned = dedupe(out.banned);
  return out;
}

/** Transforme un collage quelconque en liste de morceaux. */
function parseList(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const csv = raw.includes(',') || raw.includes(';') || raw.includes('\t') ? fromCSV(raw) : null;
  if (csv) return dedupe(csv);

  const out = [];
  for (let line of raw.split(/\r?\n/)) {
    line = line.trim();
    if (!line) continue;
    if (/^https?:\/\//i.test(line)) continue;              /* une adresse n'est pas un titre */
    line = line.replace(/^\s*\d+[\.\)]\s+/, '');           /* « 12. » en debut de ligne */
    const p = splitPair(line);
    if (p.title) out.push(p);
  }
  return dedupe(out);
}

function dedupe(list) {
  const seen = new Set(), out = [];
  for (const e of list) {
    const k = ((e.artist || '') + '|' + e.title).toLowerCase().replace(/\s+/g, ' ').trim();
    if (k === '|' || seen.has(k)) continue;
    seen.add(k);
    out.push({ artist: e.artist || '', title: e.title });
  }
  return out;
}

/* ---------- Spotify ---------- */
const playlistId = url => {
  const m = String(url || '').match(/playlist[/:]([A-Za-z0-9]+)/);
  return m ? m[1] : null;
};

function request(opt, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(opt, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
        resolve({ code: res.statusCode, body: j });
      });
    });
    req.on('error', reject);
    req.setTimeout(12000, () => req.destroy(new Error('Spotify ne répond pas')));
    if (body) req.write(body);
    req.end();
  });
}

async function spotifyToken(id, secret) {
  const body = 'grant_type=client_credentials';
  const r = await request({
    hostname: 'accounts.spotify.com', path: '/api/token', method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body)
    }
  }, body);
  if (r.code !== 200 || !r.body.access_token)
    throw new Error(r.body.error_description || 'Identifiants Spotify refusés');
  return r.body.access_token;
}

/** Lit une playlist publique. Renvoie la liste des morceaux. */
async function fromSpotify(url, id, secret) {
  const pid = playlistId(url);
  if (!pid) throw new Error("Ce lien n'est pas une playlist Spotify");
  if (!id || !secret) throw new Error('Identifiants Spotify absents — voir les réglages');
  const token = await spotifyToken(id, secret);

  const out = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await request({
      hostname: 'api.spotify.com',
      path: '/v1/playlists/' + pid + '/tracks?limit=100&offset=' + offset +
            '&fields=items(track(name,artists(name))),next',
      method: 'GET', headers: { Authorization: 'Bearer ' + token }
    });
    if (r.code === 404) throw new Error('Playlist introuvable — est-elle publique ?');
    if (r.code !== 200) throw new Error('Spotify : erreur ' + r.code);
    for (const it of r.body.items || []) {
      const t = it && it.track;
      if (t && t.name) out.push({ artist: (t.artists && t.artists[0] && t.artists[0].name) || '', title: t.name });
    }
    if (!r.body.next) break;
  }
  return dedupe(out);
}

/* ---------- rapprochement avec la bibliotheque ---------- */

/**
 * Rapproche une liste de la bibliotheque du DJ.
 * @returns {{matched:Array, missing:Array}} — les titres trouves et ceux qui manquent
 */
function resolve(entries, library, match) {
  const matched = [], missing = [];
  for (const e of entries || []) {
    const q = (e.artist ? e.artist + ' ' : '') + e.title;
    let m = match(q, library, 0.56);
    /* « Perfect by Ed Sheeran » : ce que partagent Shazam et Apple Music.
       On n'essaie qu'apres un echec : « Stand by Me » est un titre. */
    if (!m && !e.artist) {
      const b = e.title.match(/^["“«]?\s*(.+?)\s*["”»]?\s+(?:by|par|von|di|de|door)\s+(.+)$/i);
      if (b) m = match(b[2] + ' ' + b[1], library, 0.56);
    }
    if (m) matched.push({ entry: e, track: m.track, score: Math.round(m.score * 100) });
    else missing.push(e);
  }
  return { matched: matched, missing: missing };
}

/**
 * L'ADN que dessinent les morceaux voulus par le client.
 * On ne copie pas la playlist : on en tire les genres, ponderes par
 * le nombre de titres. C'est l'inspiration, pas le calque.
 */
function dnaOf(matchedTracks) {
  const count = {};
  let max = 0;
  for (const t of matchedTracks) {
    for (const tag of t.tags || []) {
      count[tag] = (count[tag] || 0) + 1;
      if (count[tag] > max) max = count[tag];
    }
  }
  const dna = {};
  for (const k of Object.keys(count)) dna[k] = Math.round(55 + (count[k] / (max || 1)) * 45);
  return dna;
}

module.exports = { parseList, parseMessage, fromSpotify, resolve, dnaOf, playlistId, splitPair, parseCSV };
