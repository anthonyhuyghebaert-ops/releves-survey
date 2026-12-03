/**
 * Réception des relevés web (DT Signs × DK Printing).
 * Le formulaire du poseur envoie le relevé ici ; il est rangé dans Google Drive,
 * dossier « Relevés survey (web) » / « PR-xxxxxx Site » / « Releve_date-heure »,
 * et un mail prévient le propriétaire du script.
 *
 * Depuis le 01/12/2026, le script met aussi en ligne, tout seul, les formulaires produits par le générateur
 * (fichiers « survey_attente_<lien>_v<n>.html » déposés dans Drive) et tient à jour la page de suivi.
 * Pour cela il lui faut un jeton GitHub, rangé dans Paramètres du projet > Propriétés du script, sous le nom GITHUB_TOKEN.
 * Depuis le 03/12/2026, il dépose aussi le survey rempli et les photos dans Monday (bouton « Envoyer dans Monday » du générateur).
 * Pour cela : propriété MONDAY_TOKEN = clé API Monday (Monday > avatar > Développeurs > Mes jetons d'accès).
 *
 * Déploiement : Déployer > Gérer les déploiements > Modifier > Nouvelle version (l'adresse ne change pas)
 *   Exécuter en tant que : Moi   ·   Qui a accès : Tout le monde
 * Puis lancer une fois la fonction « installer » (bouton Exécuter).
 */
var DOSSIER = 'Relevés survey (web)';
var SITE = 'https://anthonyhuyghebaert-ops.github.io/releves-survey/r/';
var TAILLE_MAX = 45 * 1024 * 1024;   // caractères
var ENVOIS_MAX_PAR_HEURE = 20;       // par fiche
var DEPOT = 'anthonyhuyghebaert-ops/releves-survey';
var SUIVI = 'h/on4mpypmxbiryqiv/etat.json';   // données de la page de suivi
var PUBLIES = '_formulaires mis en ligne';
var MON_COL_SURVEY = 'file_mkzkj2dk';   // PROJ - SUIVI > « Survey Fichiers »
var MON_TRAITES = '_envois Monday';

function doPost(e) {
  try {
    var txt = (e && e.postData && e.postData.contents) || '';
    if (!txt) return rep({ ok: false, erreur: 'relevé vide' });
    if (txt.length > TAILLE_MAX) return rep({ ok: false, erreur: 'relevé trop lourd' });
    var d = JSON.parse(txt);
    if (!d || d.format !== 'releve-survey' || !d.fiche || !d.reponses || typeof d.reponses !== 'object') return rep({ ok: false, erreur: 'format inconnu' });
    var lien = String(d.lien || ''), envoi = String(d.envoiId || '');
    if (!/^[a-z2-7]{16}$/.test(lien) || !/^[a-z0-9]{8,40}$/.test(envoi)) return rep({ ok: false, erreur: 'fiche inconnue' });

    var cache = CacheService.getScriptCache();
    var n = Number(cache.get('n_' + lien) || 0);
    if (n >= ENVOIS_MAX_PAR_HEURE) return rep({ ok: false, erreur: 'trop d’envois, réessaie dans une heure' });

    // la fiche doit exister sur le site des relevés
    var page = UrlFetchApp.fetch(SITE + lien + '/', { muteHttpExceptions: true });
    if (page.getResponseCode() !== 200) return rep({ ok: false, erreur: 'fiche inconnue' });
    cache.put('n_' + lien, String(n + 1), 3600);

    var pr = propre(d.fiche.pr || 'PR à confirmer'), site = propre(d.fiche.site || '');
    var stamp = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyyMMdd-HHmm');
    var racine = sousDossier(DriveApp.getRootFolder(), DOSSIER);
    var dos = sousDossier(racine, (pr + ' ' + site).trim());
    var cible = dos.createFolder('Releve_' + stamp + (d.test ? '_ESSAI' : ''));
    var base = 'Releve_' + pr + (site ? '_' + site.replace(/ /g, '-') : '') + '_' + stamp;

    // récapitulatif PDF, s'il a pu être produit par le téléphone
    var pdf = d.pdf; delete d.pdf;
    if (pdf && /^[A-Za-z0-9+\/=]+$/.test(pdf)) cible.createFile(Utilities.newBlob(Utilities.base64Decode(pdf), 'application/pdf', base + '.pdf'));

    // données complètes (photos comprises) : c'est ce fichier qu'on importe dans le générateur
    cible.createFile(Utilities.newBlob(JSON.stringify(d), 'application/json', base + '.json'));

    // photos du poseur, une par fichier
    var nbPhotos = 0, ph = d.photos || {};
    Object.keys(ph).slice(0, 120).forEach(function (id) {
      var m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(ph[id]));
      if (!m) return;
      var ref = propre(((d.reponses[id] || {}).ref) || id).replace(/ /g, '-');
      cible.createFile(Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/jpeg', ref + '.jpg'));
      nbPhotos++;
    });

    cache.put('e_' + envoi, stamp, 21600);

    // page de suivi : ce dossier passe en « relevé reçu » (jamais bloquant pour la réception)
    if (!d.test) {
      try {
        var url = cible.getUrl(), quand = new Date().toISOString();
        majSuivi(function (E) { E.dossiers.forEach(function (x) { if (x.lien === lien) x.recu = { le: quand, dossier: url }; }); });
      } catch (err) { /* le relevé est rangé même si la page de suivi n'a pas pu être mise à jour */ }
    }

    var nb = Object.keys(d.reponses).length, po = d.poseur || {};
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
        (d.test ? '[ESSAI] ' : '') + 'Relevé reçu · ' + pr + ' · ' + site,
        'Relevé web reçu le ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy à HH:mm') + '.\n\n' +
        'Dossier : ' + pr + ' · ' + site + '\n' +
        'Poseur : ' + propre(po.nom || 'non renseigné') + (po.tel ? ' · ' + propre(po.tel) : '') + (po.email ? ' · ' + propre(po.email) : '') + '\n' +
        'Points : ' + nb + ' · Photos : ' + nbPhotos + '\n\n' +
        'Dossier Drive : ' + cible.getUrl() + '\n\n' +
        'Pour reporter les valeurs sur la fiche : générateur > étape PDF > « Importer le relevé du poseur », avec le fichier ' + base + '.json.');
    } catch (err) { /* le relevé est rangé même si le mail ne part pas */ }

    return rep({ ok: true, recu: stamp });
  } catch (err) {
    return rep({ ok: false, erreur: 'erreur du serveur' });
  }
}

/* Vérification : le formulaire demande si un envoi a bien été reçu. */
function doGet(e) {
  var p = (e && e.parameter) || {}, id = String(p.check || ''), cb = String(p.callback || '');
  var recu = /^[a-z0-9]{8,40}$/.test(id) && !!CacheService.getScriptCache().get('e_' + id);
  var json = JSON.stringify({ recu: recu });
  if (/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(cb)) return ContentService.createTextOutput(cb + '(' + json + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function rep(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function propre(s) { return String(s).replace(/[\\\/:*?"<>|\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); }
function sousDossier(parent, nom) { var it = parent.getFoldersByName(nom); return it.hasNext() ? it.next() : parent.createFolder(nom); }

/* ---------- mise en ligne automatique des formulaires ---------- */
function jeton() { return PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN') || ''; }
function gh(methode, chemin, corps, brut) {
  var t = jeton(); if (!t) throw new Error('jeton GitHub absent');
  var o = { method: methode, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + t, Accept: brut ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
  if (corps) { o.contentType = 'application/json'; o.payload = JSON.stringify(corps); }
  return UrlFetchApp.fetch('https://api.github.com/repos/' + DEPOT + '/contents/' + chemin.split('/').map(encodeURIComponent).join('/') + (methode === 'get' ? '?ref=main' : ''), o);
}
/* empreinte du fichier déjà en ligne (nécessaire pour le remplacer), ou '' s'il n'existe pas */
function ghSha(chemin) {
  var dossier = chemin.split('/').slice(0, -1).join('/'), nom = chemin.split('/').pop();
  var r = gh('get', dossier); if (r.getResponseCode() === 404) return '';
  if (r.getResponseCode() !== 200) throw new Error('lecture GitHub ' + r.getResponseCode());
  var l = JSON.parse(r.getContentText()), sha = '';
  (Array.isArray(l) ? l : []).forEach(function (x) { if (x.name === nom) sha = x.sha; });
  return sha;
}
function ghEcrire(chemin, texte, message) {
  for (var essai = 0; essai < 2; essai++) {
    var corps = { message: message, branch: 'main', content: Utilities.base64Encode(texte, Utilities.Charset.UTF_8) }, sha = ghSha(chemin);
    if (sha) corps.sha = sha;
    var r = gh('put', chemin, corps), c = r.getResponseCode();
    if (c === 200 || c === 201) return;
    if (c !== 409 && c !== 422) throw new Error('écriture GitHub ' + c);
    Utilities.sleep(1500);
  }
  throw new Error('écriture GitHub refusée deux fois');
}
/* page de suivi : lit l'état, applique le changement, le réécrit */
function majSuivi(changer) {
  if (!jeton()) return;
  var r = gh('get', SUIVI, null, true), E = { dossiers: [] };
  if (r.getResponseCode() === 200) E = JSON.parse(r.getContentText());
  else if (r.getResponseCode() !== 404) throw new Error('lecture du suivi ' + r.getResponseCode());
  if (!E || !Array.isArray(E.dossiers)) E = { dossiers: [] };
  changer(E);
  E.dossiers.sort(function (a, b) { return a.pr < b.pr ? 1 : a.pr > b.pr ? -1 : 0; });
  E.majLe = new Date().toISOString(); E.verifieLe = E.majLe; E.auto = true;
  ghEcrire(SUIVI, JSON.stringify(E, null, 1), 'Suivi des relevés : mise à jour automatique');
}
/* Lancé toutes les minutes : met en ligne les formulaires déposés par le générateur. */
function publierEnAttente() {
  if (!jeton()) return;
  var verrou = LockService.getScriptLock(); if (!verrou.tryLock(500)) return;
  try {
    var it = DriveApp.searchFiles('title contains "survey_attente_" and trashed = false'), faits = 0;
    while (it.hasNext() && faits < 4) {
      var f = it.next(), m = /^survey_attente_([a-z2-7]{16})_v(\d{1,4})\.html$/.exec(f.getName()); if (!m) continue;
      faits++;
      var lien = m[1], v = Number(m[2]);
      try {
        var html = f.getBlob().getDataAsString('UTF-8');
        if (html.length > 20 * 1024 * 1024) throw new Error('fichier trop lourd');
        var dm = /\/\*__DATA__\*\/(\{[\s\S]*?\});\r?\n/.exec(html); if (!dm) throw new Error('données introuvables');
        var d = JSON.parse(dm[1]), F = d.fiche || {};
        if (d.format !== 'fiche-survey' || !F.lien) throw new Error('format inconnu');
        if (F.lien !== lien || Number(F.version) !== v) throw new Error('lien ou version incohérents');
        if (/[^\x00-\x7f]/.test(html)) throw new Error('page non conforme');
        /* une version plus ancienne que celle déjà en ligne n'écrase rien */
        var enLigne = 0, rs = gh('get', SUIVI, null, true);
        if (rs.getResponseCode() === 200) { try { JSON.parse(rs.getContentText()).dossiers.forEach(function (y) { if (y.lien === lien) enLigne = Number(y.v) || 0; }); } catch (e0) { enLigne = 0; } }
        if (enLigne > v) { f.setName('survey_perime_' + lien + '_v' + v + '.html'); continue; }
        ghEcrire('r/' + lien + '/index.html', html, 'Formulaire ' + propre(F.pr || '') + ' ' + propre(F.site || '') + ' v' + v + ' (publication automatique)');
        var pts = 0, tot = 0; (d.zones || []).forEach(function (z) { pts += (z.elements || []).length; if (z.totem) tot++; }); if (d.cablageGeneral) pts++;
        majSuivi(function (E) {
          var x = null; E.dossiers.forEach(function (y) { if (y.lien === lien) x = y; });
          if (!x) { x = { lien: lien, recu: null }; E.dossiers.push(x); }
          x.pr = String(F.pr || 'PR à confirmer'); x.site = String(F.site || ''); x.enseigne = String(F.enseigne || ''); x.adresse = String(F.adresse || '');
          x.v = v; x.points = pts; x.zones = (d.zones || []).length; x.totems = tot;
        });
        f.setName('survey_enligne_' + lien + '_v' + v + '.html');
        try { f.moveTo(sousDossier(sousDossier(DriveApp.getRootFolder(), DOSSIER), PUBLIES)); } catch (e2) { /* le fichier reste où il est, sans conséquence */ }
      } catch (err) {
        f.setName('survey_erreur_' + lien + '_v' + v + '.html');
        try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Formulaire non mis en ligne · ' + lien + ' v' + v, 'Le formulaire déposé par le générateur n’a pas pu être mis en ligne : ' + err.message + '.\n\nDépose le fichier « Formulaire web » à Claude pour le publier.'); } catch (e3) { /* rien */ }
      }
    }
  } finally { verrou.releaseLock(); }
}
/* ---------- envoi du survey dans Monday ---------- */
function jetonMonday() { return PropertiesService.getScriptProperties().getProperty('MONDAY_TOKEN') || ''; }
function mondayFichier(itemId, blob, updateId) {
  var q = updateId ? 'mutation ($file: File!) { add_file_to_update (update_id: ' + Number(updateId) + ', file: $file) { id } }'
                   : 'mutation ($file: File!) { add_file_to_column (item_id: ' + Number(itemId) + ', column_id: "' + MON_COL_SURVEY + '", file: $file) { id } }';
  for (var essai = 0; essai < 3; essai++) {
    var r = UrlFetchApp.fetch('https://api.monday.com/v2/file', { method: 'post', muteHttpExceptions: true, headers: { Authorization: jetonMonday(), 'API-Version': '2024-10' }, payload: { query: q, 'variables[file]': blob } });
    var c = r.getResponseCode(), t = r.getContentText();
    if (c === 200 && t.indexOf('"errors"') < 0 && t.indexOf('error_code') < 0) return;
    if (c !== 429 && c < 500) throw new Error('Monday a refusé ' + blob.getName() + ' (' + c + ' ' + t.slice(0, 160) + ')');
    Utilities.sleep(4000);
  }
  throw new Error('Monday ne répond pas pour ' + blob.getName());
}
function mondayGql(q) {
  var r = UrlFetchApp.fetch('https://api.monday.com/v2', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: jetonMonday(), 'API-Version': '2024-10' }, payload: JSON.stringify({ query: q }) });
  var j = JSON.parse(r.getContentText() || '{}'); if (r.getResponseCode() !== 200 || j.errors) throw new Error('Monday : ' + r.getContentText().slice(0, 200)); return j.data;
}
/* Lancé toutes les minutes : traite les demandes « survey_monday_attente_*.json » déposées par le générateur. */
function envoyerMondayEnAttente() {
  if (!jetonMonday()) return;
  var verrou = LockService.getScriptLock(); if (!verrou.tryLock(500)) return;
  try {
    var it = DriveApp.searchFiles('title contains "survey_monday_attente_" and trashed = false'), faits = 0;
    while (it.hasNext() && faits < 2) {
      var f = it.next(), m = /^survey_monday_attente_(\d{6,})_(\d{14})\.json$/.exec(f.getName()); if (!m) continue;
      faits++;
      try {
        var d = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
        if (d.format !== 'survey-monday' || String(d.com) !== m[1] || !d.pdf) throw new Error('demande illisible');
        var pdf = DriveApp.getFileById(d.pdf), photos = [], dossier = null;
        if (d.releve) { try { var ps = DriveApp.getFileById(d.releve).getParents(); if (ps.hasNext()) dossier = ps.next(); } catch (e0) { dossier = null; } }
        if (dossier) {
          var fs = dossier.getFiles();
          while (fs.hasNext()) { var x = fs.next(); if (/^image\//.test(x.getMimeType())) photos.push(x); }
          photos.sort(function (a, b) { var sa = /^Photo-supplementaire/i.test(a.getName()) ? 1 : 0, sb = /^Photo-supplementaire/i.test(b.getName()) ? 1 : 0; return sa - sb || (a.getName() < b.getName() ? -1 : 1); });
          try { pdf.moveTo(dossier); } catch (e1) { /* le PDF reste à la racine, sans conséquence */ }
        }
        var titre = 'Survey reçu du poseur · ' + propre(d.pr) + ' ' + propre(d.site);
        if (d.proj) {
          mondayFichier(d.proj, pdf.getBlob());
          photos.forEach(function (p) { mondayFichier(d.proj, p.getBlob()); });
        } else {
          var u = mondayGql('mutation { create_update (item_id: ' + Number(d.com) + ', body: "' + (titre + ' : PDF rempli et ' + photos.length + ' photo(s) en pièces jointes. Aucun projet PROJ - SUIVI lié à ce dossier.').replace(/"/g, '\\"') + '") { id } }');
          var uid = u && u.create_update && u.create_update.id;
          mondayFichier(null, pdf.getBlob(), uid);
          photos.forEach(function (p) { mondayFichier(null, p.getBlob(), uid); });
        }
        f.setName('survey_monday_ok_' + m[1] + '_' + m[2] + '_' + (photos.length + 1) + 'f.json');
      } catch (err) {
        f.setName('survey_monday_erreur_' + m[1] + '_' + m[2] + '.json');
        try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Survey non envoyé dans Monday · ' + m[1], 'Le survey n’a pas pu être déposé dans Monday : ' + err.message + '.\n\nRelance « Envoyer dans Monday » depuis le générateur, ou dépose le PDF à la main.'); } catch (e3) { /* rien */ }
      }
      try { f.moveTo(sousDossier(sousDossier(DriveApp.getRootFolder(), DOSSIER), MON_TRAITES)); } catch (e2) { /* reste en place */ }
    }
  } finally { verrou.releaseLock(); }
}
/* Toutes les minutes : formulaires à mettre en ligne, puis surveys à envoyer dans Monday. */
function toutesLesMinutes() {
  try { publierEnAttente(); } catch (e) { /* une erreur n'empêche pas l'autre tâche */ }
  try { envoyerMondayEnAttente(); } catch (e) { /* idem */ }
}

/* À lancer une fois à la main (bouton Exécuter) après avoir rangé le jeton GitHub : vérifie l'accès et programme la mise en ligne. */
function installer() {
  autoriser();
  if (jetonMonday()) { var me = mondayGql('query { me { name } }'); Logger.log('Clé Monday valide : ' + (me && me.me && me.me.name)); }
  else Logger.log('Pas de clé MONDAY_TOKEN : l’envoi dans Monday restera inactif.');
  if (!jeton()) throw new Error('Jeton absent : Paramètres du projet > Propriétés du script > ajouter GITHUB_TOKEN.');
  var r = gh('get', 'r');
  if (r.getResponseCode() !== 200) throw new Error('Le jeton ne donne pas accès au dépôt ' + DEPOT + ' (code ' + r.getResponseCode() + '). Vérifie qu’il a le droit « Contents : Read and write » sur ce dépôt.');
  majSuivi(function (E) { /* simple réécriture : prouve que l'écriture fonctionne */ });
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['publierEnAttente', 'toutesLesMinutes'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('toutesLesMinutes').timeBased().everyMinutes(1).create();
  Logger.log('Installation terminée : accès GitHub vérifié, page de suivi réécrite, mise en ligne programmée toutes les minutes.');
}

/* Demande les autorisations Drive, mail et accès web (appelée par « installer »). */
function autoriser() {
  sousDossier(DriveApp.getRootFolder(), DOSSIER);
  UrlFetchApp.fetch(SITE, { muteHttpExceptions: true });
  MailApp.getRemainingDailyQuota();
  Logger.log('Autorisations données. Dossier « ' + DOSSIER + ' » prêt dans Mon Drive.');
}
