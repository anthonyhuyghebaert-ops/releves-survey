// Construit la page d'accueil (version téléphone) : liste des dossiers en ligne + relevés reçus.
// Usage : node outils/accueil.js   (lit fiches/*/donnees-fiche.json et outils/recus.json, écrit h/<code>/etat.json)
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const code = fs.readdirSync(path.join(root, 'h')).filter((d) => /^[a-z2-7]{16}$/.test(d))[0];
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, 'recus.json'), 'utf8'));
const etatPath = path.join(root, 'h', code, 'etat.json'), old = fs.existsSync(etatPath) ? JSON.parse(fs.readFileSync(etatPath, 'utf8')) : { dossiers: [] };
// Attention : quand le script Google tient la page à jour (auto), faire un git pull avant de lancer cet outil.
const out = { majLe: new Date().toISOString(), verifieLe: rec.verifieLe, auto: !!old.auto, dossiers: [] };
for (const d of fs.readdirSync(path.join(root, 'fiches'))) {
  const f = path.join(root, 'fiches', d, 'donnees-fiche.json'); if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), F = j.fiche; let pts = 0, tot = 0;
  (j.zones || []).forEach((z) => { pts += (z.elements || []).length; if (z.totem) tot++; }); if (j.cablageGeneral) pts++;
  const r = rec.recus.filter((x) => x.pr === F.pr && !x.essai).sort((a, b) => (a.le < b.le ? 1 : -1))[0] || null;
  out.dossiers.push({ pr: F.pr, site: F.site, enseigne: F.enseigne || '', adresse: F.adresse || '', v: F.version, lien: F.lien, points: pts, zones: (j.zones || []).length, totems: tot, recu: r ? { le: r.le, dossier: r.dossier || '' } : ((old.dossiers.find((o) => o.lien === F.lien) || {}).recu || null) });
}
out.dossiers.sort((a, b) => (a.pr < b.pr ? 1 : -1));
fs.writeFileSync(path.join(root, 'h', code, 'etat.json'), JSON.stringify(out, null, 1));
console.log('h/' + code + '/', out.dossiers.length, 'dossiers,', out.dossiers.filter((d) => d.recu).length, 'reçu(s)');
