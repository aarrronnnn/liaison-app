'use strict';
/* ============================================================
   L'ESSAI REEL : ON OUVRE LIAISON POUR DE VRAI.

   Les autres essais dessinent les ecrans dans un navigateur et
   appellent les modules un par un. Aucun n'ouvrait l'application :
   une faute dans main.js, un module absent du paquet, un ffmpeg de
   la mauvaise architecture passaient au travers jusqu'au DJ.

   Ici, une machine neuve : pas de reglages, une base Serato et de
   vrais fichiers audio dans un dossier temporaire. On regarde ce
   qu'un DJ regarde le premier soir — la bibliotheque arrive, un
   morceau est pose, des propositions sortent, SOS repond, les
   reglages s'ouvrent, on relance et tout est encore la.

     node build/essai-reel.js                     → les sources
     node build/essai-reel.js <binaire empaquete> → ce que le DJ installe

   LIAISON_API vise un port ferme : rien n'est envoye, rien n'est
   compte, et on verifie au passage que l'app vit sans internet.
   ============================================================ */
const fs = require('fs'), os = require('os'), path = require('path');
let electronPW;
try { electronPW = require('playwright')._electron; } catch (e) { console.log('essai reel : playwright absent, non joue.'); process.exit(0); }

const RACINE = path.join(__dirname, '..');
const BIN = process.argv[2] || null;
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'liaison-reel-')));
const MUSIQUE = path.join(TMP, 'Musique DJ é');          /* un accent et une espace, comme chez les gens */
let ko = 0;
const verifier = (q, ok, d) => { console.log('  ' + (ok ? 'ok   ' : 'RATE ') + q + (d == null ? '' : '  (' + d + ')')); if (!ok) ko++; };
const attendre = async (f, ms, pas) => { const fin = Date.now() + ms; let v; do { try { v = await f(); } catch (e) { v = null; } if (v) return v; await new Promise(r => setTimeout(r, pas || 250)); } while (Date.now() < fin); return v; };

require('./_faux-disque').poser(MUSIQUE, 36, 'Titre');

async function ouvrir(profil, extra) {
  const args = (BIN ? [] : [RACINE]).concat(['--user-data-dir=' + profil], process.platform === 'linux' ? ['--no-sandbox'] : [], extra || []);
  const env = Object.assign({}, process.env, { LIAISON_MUSIQUE: MUSIQUE, LIAISON_API: 'http://127.0.0.1:9' });
  const o = { args, env, timeout: 90000 };
  o.executablePath = BIN || require('electron');
  const app = await electronPW.launch(o);
  app.erreurs = [];
  app.on('window', w => w.on('pageerror', e => app.erreurs.push(w.url().split('/').pop() + ' : ' + e.message)));
  const page = f => attendre(() => app.windows().find(w => w.url().includes(f)), 30000);
  return { app, page };
}
const fermer = async app => { try { await app.evaluate(({ app: a }) => { setTimeout(() => a.exit(0), 50); }); } catch (e) {} await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]); };

(async () => {
  console.log('\nessai reel — ' + process.platform + ' ' + process.arch + (BIN ? ' — paquet ' + path.basename(BIN) : ' — sources') + '\n');
  const profil = path.join(TMP, 'profil'); fs.mkdirSync(profil);
  let t = Date.now();
  let { app, page } = await ouvrir(profil);
  const w = await page('widget.html');
  verifier('l\'application s\'ouvre', !!w, ((Date.now() - t) / 1000).toFixed(1) + ' s');
  if (!w) throw new Error('pas de widget');
  const infos = await app.evaluate(({ app: a }) => ({ v: a.getVersion(), profil: a.getPath('userData'), region: a.getLocaleCountryCode() }));
  verifier('la bonne version', infos.v === require('../package.json').version, infos.v);
  verifier('le profil d\'essai est isole', path.resolve(infos.profil).toLowerCase() === path.resolve(profil).toLowerCase(), infos.profil);
  verifier('la fenetre d\'accueil se montre', !!(await page('licence.html')));

  const cfg = await attendre(async () => { const c = await w.evaluate(() => window.liaison.getConfig()); return c && c.libraryCount >= 36 ? c : null; }, 60000, 500);
  verifier('la bibliotheque Serato est lue toute seule', !!cfg, cfg && cfg.libraryCount + ' titres');
  if (cfg) {
    const P = require('../src/pays'), attendu = P.paysDeDepart(infos.region, cfg.config.langue === 'auto' ? '' : cfg.config.langue);
    verifier('le contexte part du pays de l\'ordinateur', infos.region ? cfg.config.pack === attendu + '-club' : /-club$/.test(cfg.config.pack), (infos.region || 'inconnu') + ' → ' + cfg.config.pack);
  }
  /* La demo part toute seule un peu apres l'ouverture. On l'attend avant
     de l'arreter : coupee trop tot, elle demarrait par-dessus le morceau
     de l'essai, une fois sur dix, et aucun point de mix n'etait calcule. */
  const enDemo = () => w.evaluate(() => window.liaison.getConfig()).then(c => !!c.demo);
  verifier('la demo se lance au premier demarrage', !!(await attendre(enDemo, 20000, 100)));
  await w.evaluate(() => window.liaison.demoArreter()).catch(() => {});
  verifier('la demo s\'arrete quand on le demande', !!(await attendre(async () => !(await enDemo()), 5000, 100)));
  const trouve = await attendre(async () => { const r = await w.evaluate(() => window.liaison.searchTrack('Titre 7')); return r && r.length ? r : null; }, 15000);
  verifier('la recherche trouve un titre', !!trouve, trouve && trouve.length);
  if (trouve) {
    const r0 = trouve.find(x => (x.title || (x.track && x.track.title)) === 'Titre 7') || trouve[0];
    await w.evaluate(id => window.liaison.loadTrack(id), r0.id != null ? r0.id : r0.track.id);
    const prop = await attendre(async () => { const r = await w.evaluate(() => window.liaison.suggest()); const l = Array.isArray(r) ? r : (r && (r.list || r.items || r.suggestions)); return l && l.length ? l : null; }, 15000);
    verifier('un morceau pose, des propositions sortent', !!prop, prop && prop.length);
    if (prop) {
      const nom = x => x.title || (x.track && x.track.title);
      verifier('jamais le morceau qui tourne', prop.every(x => nom(x) !== 'Titre 7'));
      verifier('elles s\'affichent dans le widget', !!(await attendre(() => w.evaluate(() => document.querySelectorAll('#list .n').length), 10000)));
    }
    const sos = await w.evaluate(() => window.liaison.rescue()).catch(e => ({ erreur: e.message }));
    const lsos = Array.isArray(sos) ? sos : (sos && (sos.list || sos.items || sos.suggestions));
    verifier('SOS repond', !!(lsos && lsos.length), lsos ? lsos.length : JSON.stringify(sos).slice(0, 120));
  }
  const an = await attendre(async () => { const x = await w.evaluate(() => window.liaison.analysisState()); return x && x.structure && x.structure.reussis > 0 ? x : null; }, 240000, 1000);
  const etat = an || await w.evaluate(() => window.liaison.analysisState()).catch(() => null);
  verifier('l\'analyse lit les fichiers audio (ffmpeg)', !!an && !an.panne && !an.structure.rates, JSON.stringify(etat && { structure: etat.structure, panne: etat.panne }).slice(0, 220));

  /* Rien n'est revenu : qui tourne encore, et depuis quand ? */
  if (!an) {
    console.log('  etat complet : ' + JSON.stringify(etat).slice(0, 700));
    if (process.platform !== 'win32') try {
      const ps = require('child_process').execSync('ps -axo pid,ppid,etime,time,stat,command', { maxBuffer: 1 << 24 }).toString();
      console.log(ps.split('\n').filter(l => /ffmpeg|ffprobe|syspolicyd|XprotectService/.test(l)).map(l => '  ' + l.slice(0, 230)).join('\n'));
      const id = (ps.match(/^\s*(\d+).*ffmpeg-static/m) || [])[1];
      if (id && process.platform === 'darwin') console.log(require('child_process').execSync('sample ' + id + ' 1 2>/dev/null | head -45').toString());
    } catch (e) { console.log('  ps : ' + e.message.slice(0, 120)); }
  }

  const ses = await w.evaluate(() => window.liaison.startSession()).catch(e => ({ erreur: e.message }));
  verifier('la session des invites s\'ouvre sans internet', !!(ses && (ses.url || ses.ouvert || ses.ok)), JSON.stringify(ses).slice(0, 90));
  await w.evaluate(() => window.liaison.stopSession()).catch(() => {});

  await w.evaluate(() => window.liaison.openSettings());
  const reg = await page('settings.html');
  verifier('les reglages s\'ouvrent', !!reg);
  if (reg) {
    await reg.waitForLoadState('domcontentloaded');
    for (const [l, mot] of [['de', 'Einstellungen'], ['pt', 'Ajustes'], ['nl', 'Instellingen'], ['es', 'Ajustes'], ['it', 'Impostazioni'], ['en', 'Settings'], ['fr', 'Réglages']]) {
      await w.evaluate(x => window.liaison.setConfig({ langue: x }), l).catch(() => {});
      const ok = await attendre(() => reg.evaluate(([a, m]) => document.documentElement.lang === a && document.querySelector('.sub').textContent.includes(m), [l, mot]), 15000);
      verifier('l\'app passe en ' + l + ' sans redemarrer', !!ok);
    }
    if (process.env.CAPTURES) { fs.mkdirSync(process.env.CAPTURES, { recursive: true }); await reg.screenshot({ path: path.join(process.env.CAPTURES, 'reglages.png') }).catch(() => {}); await w.screenshot({ path: path.join(process.env.CAPTURES, 'widget.png') }).catch(() => {}); }
  }
  await w.evaluate(() => window.liaison.setConfig({ langue: 'pt', pack: 'br-mariage' }));
  await new Promise(r => setTimeout(r, 600));
  verifier('aucune erreur dans les fenetres', app.erreurs.length === 0, app.erreurs.slice(0, 3).join(' | ') || null);
  const pannes = path.join(profil, 'incidents.json');
  const inc = fs.existsSync(pannes) ? fs.readFileSync(pannes, 'utf8') : '';
  verifier('aucune panne notee par l\'app', !/"quoi"/.test(inc), inc.slice(0, 300) || null);
  await fermer(app);

  t = Date.now();
  ({ app, page } = await ouvrir(profil));
  const w2 = await page('widget.html');
  const c2 = w2 && await attendre(async () => { const c = await w2.evaluate(() => window.liaison.getConfig()); return c && c.libraryCount >= 36 ? c : null; }, 60000, 300);
  verifier('relancee, la bibliotheque est encore la', !!c2, c2 && ((Date.now() - t) / 1000).toFixed(1) + ' s');
  verifier('relancee, les reglages sont gardes', !!c2 && c2.config.langue === 'pt' && c2.config.pack === 'br-mariage', c2 && c2.config.langue + ' ' + c2.config.pack);
  await fermer(app);
  console.log('\n' + (ko ? ko + ' RATE(S)' : 'essai reel : le premier soir se passe bien.'));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
