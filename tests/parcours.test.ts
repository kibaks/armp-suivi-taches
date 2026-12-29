import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { type Base, ouvrir } from '../server/base.ts';
import { creerApp } from '../server/app.ts';
import { MOT_DE_PASSE_ESSAI, charger } from '../server/demo.ts';

// Avec URL_TEST, les mêmes tests tournent sur un vrai PostgreSQL au lieu du PostgreSQL embarqué.
let base: Base, serveur: Server, url = '', heure = new Date('2027-01-15T15:00:00Z');
const cookies: Record<string, string> = {};
async function appel(qui: string, methode: string, chemin: string, corps?: unknown, entetes: Record<string, string> = { 'X-Demande': '1' }) {
  const r = await fetch(url + chemin, { method: methode, headers: { ...entetes, ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(cookies[qui] ? { Cookie: cookies[qui] } : {}) }, body: corps ? JSON.stringify(corps) : undefined }), c = r.headers.get('set-cookie'); if (c) cookies[qui] = c.split(';')[0];
  const type = r.headers.get('content-type') ?? ''; return { code: r.status, d: type.includes('json') ? await r.json() as any : Buffer.from(await r.arrayBuffer()) as any };
}
const ok = async (...a: Parameters<typeof appel>) => { const r = await appel(...a); assert.ok(r.code < 300, `${a[1]} ${a[2]} : ${r.code} ${JSON.stringify(r.d)}`); return r.d; };
const refuse = async (code: number, ...a: Parameters<typeof appel>) => { const r = await appel(...a); assert.equal(r.code, code, `${a[1]} ${a[2]} : ${r.code} ${JSON.stringify(r.d)}`); return r.d.erreur as string; };
const semaine = '/rapports?type=semaine&date=2027-01-13';

const connecter = async () => { for (const q of ['admin', 'directeur', 'chef', 'agent', 'collegue']) await ok(q, 'POST', '/connexion', { email: `${q}@essai.cd`, motDePasse: MOT_DE_PASSE_ESSAI }); };

before(async () => {
  base = await ouvrir(process.env.URL_TEST); await charger(base, '2027-01-15'); await base.q("update utilisateurs set cree_le='2026-12-01'");
  serveur = creerApp({ base, maintenant: () => heure }).listen(0); await new Promise(r => serveur.once('listening', r)); url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api`;
  await connecter();
});
after(async () => { serveur.close(); await base.fermer(); });

test('accès : sans session, sans en-tête, mauvais mot de passe, droits par rôle', async () => {
  await refuse(401, 'personne', 'GET', '/moi'); await refuse(403, 'agent', 'POST', '/taches', {}, {}); await refuse(401, 'x', 'POST', '/connexion', { email: 'agent@essai.cd', motDePasse: 'faux' }); await refuse(409, 'x', 'POST', '/installation', { nom: 'X', email: 'x@x.cd', motDePasse: 'longmotdepasse' });
  for (const c of ['/utilisateurs', '/journal', '/feries', '/activites']) await refuse(403, 'agent', 'GET', c); await refuse(403, 'chef', 'PUT', '/parametres', {}); await refuse(403, 'admin', 'POST', '/taches', { jour: '2027-01-15' });
});
test('la durée et les analyses s’activent par réglage', async () => { const g = (await ok('admin', 'GET', '/moi')).reglages; assert.equal(g.saisie.duree, 'non'); g.saisie.duree = 'facultative'; g.saisie.echeance = true; await ok('admin', 'PUT', '/parametres', g); assert.equal((await ok('agent', 'GET', '/moi')).reglages.saisie.duree, 'facultative'); });
test('la semaine se compile et suit le périmètre', async () => {
  const r = await ok('agent', 'GET', semaine); assert.equal(r.document.periode, 'DU 11 AU 15 JANVIER 2027'); assert.deepEqual(r.document.entete, ['DIRECTION DES STATISTIQUES ET DE LA COMMUNICATION', 'DIVISION DE L’INFORMATIQUE']); assert.equal(r.document.lignes.length, 4); assert.equal(r.indicateurs.taux, 75);
  assert.deepEqual(r.prevu.map((x: any) => x.nom), ['Exemple Chef']); assert.ok(r.peutSoumettre);
  const moi = (await ok('agent', 'GET', '/moi')).id; for (const q of ['chef', 'directeur']) assert.equal((await ok(q, 'GET', `${semaine}&agent=${moi}`)).agent.id, moi); await refuse(403, 'collegue', 'GET', `${semaine}&agent=${moi}`); await refuse(403, 'agent', 'GET', `/rapports/fichier/pdf?type=semaine&date=2027-01-13&agent=${(await ok('collegue', 'GET', '/moi')).id}`);
});
test('saisie : reprise, champs obligatoires, délai et avenir', async () => {
  const j = await ok('agent', 'GET', '/jour?date=2027-01-15'); assert.deepEqual(j.aReprendre.map((t: any) => t.intitule).sort(), ['Préparation de l’inventaire']); assert.equal(j.raison, null);
  const base0 = { jour: '2027-01-15', activite: 'Rédaction', intitule: 'Note de service', minutes: 30 };
  assert.match(await refuse(400, 'agent', 'POST', '/taches', { ...base0, statut: 'bloquee' }), /bloque/); await refuse(400, 'agent', 'POST', '/taches', { ...base0, statut: 'en_cours', minutes: 1500 });
  const { id } = await ok('agent', 'POST', '/taches', { ...base0, statut: 'en_cours' }); await refuse(404, 'collegue', 'PUT', '/taches/' + id, { jour: '2027-01-15', statut: 'terminee' }); await ok('agent', 'PUT', '/taches/' + id, { jour: '2027-01-15', statut: 'terminee', resultat: 'Note signée', minutes: 45 });
  await ok('agent', 'DELETE', `/taches/${id}?jour=2027-01-15`); await refuse(409, 'agent', 'POST', '/taches', { ...base0, jour: '2027-01-16', statut: 'en_cours' }); assert.match(await refuse(409, 'agent', 'POST', '/taches', { ...base0, jour: '2027-01-08', statut: 'en_cours' }), /5 jours/); await refuse(400, 'agent', 'GET', '/jour?date=2027-02-31');
});
test('une tâche à faire n’entre pas dans le rapport avant d’être commencée', async () => { const n = async () => (await ok('collegue', 'GET', semaine)).document.lignes.flatMap((l: any) => l.taches).length, avant = await n(); const { id } = await ok('collegue', 'POST', '/taches', { jour: '2027-01-14', activite: 'Réseau et serveurs', intitule: 'Changer le routeur', statut: 'a_faire' }); assert.equal(await n(), avant); assert.ok((await ok('collegue', 'GET', '/jour?date=2027-01-15')).aReprendre.some((t: any) => t.tacheId === id)); await ok('collegue', 'PUT', '/taches/' + id, { jour: '2027-01-15', statut: 'en_cours', minutes: 60 }); assert.equal(await n(), avant + 1); });
test('circuit hebdomadaire : envoi, verrou, renvoi, correction, validation, réouverture', async () => {
  await refuse(400, 'agent', 'POST', '/rapports/soumettre', { type: 'jour', date: '2027-01-15' }); assert.equal((await ok('agent', 'POST', '/rapports/soumettre', { type: 'semaine', date: '2027-01-13' })).etat, 'soumis'); await refuse(409, 'agent', 'POST', '/rapports/soumettre', { type: 'semaine', date: '2027-01-13' });
  const tache = (await ok('agent', 'GET', '/jour?date=2027-01-15')).taches[0]; assert.match(await refuse(409, 'agent', 'PUT', '/taches/' + tache.tacheId, { jour: '2027-01-15', statut: 'terminee', minutes: 10 }), /hebdomadaire/);
  const x = (await ok('chef', 'GET', '/equipe')).aValider[0]; assert.equal(x.type, 'semaine'); await refuse(403, 'agent', 'POST', `/rapports/${x.id}/decision`, { decision: 'valider' }); await refuse(403, 'directeur', 'POST', `/rapports/${x.id}/decision`, { decision: 'valider' }); await refuse(400, 'chef', 'POST', `/rapports/${x.id}/decision`, { decision: 'renvoyer' });
  await ok('chef', 'POST', `/rapports/${x.id}/decision`, { decision: 'renvoyer', commentaire: 'Précisez le résultat' }); let r = await ok('agent', 'GET', semaine); assert.equal(r.etat, 'renvoye'); assert.equal(r.commentaire, 'Précisez le résultat');
  heure = new Date('2027-01-25T09:00:00Z'); await refuse(401, 'agent', 'GET', '/moi'); await connecter(); await ok('agent', 'PUT', '/taches/' + tache.tacheId, { jour: '2027-01-15', statut: 'terminee', resultat: 'Résultat précisé', minutes: 120 }); // au-delà de 5 jours, permis parce que le rapport a été renvoyé
  await ok('agent', 'POST', '/rapports/soumettre', { type: 'semaine', date: '2027-01-13' }); r = await ok('agent', 'GET', semaine); await ok('chef', 'POST', `/rapports/${r.id}/decision`, { decision: 'valider' }); r = await ok('agent', 'GET', semaine); assert.equal(r.etat, 'valide'); assert.equal(r.version, 2); assert.equal(r.circuit[0].par, 'Exemple Chef'); await refuse(409, 'chef', 'POST', `/rapports/${r.id}/decision`, { decision: 'valider' });
  await refuse(403, 'agent', 'POST', `/rapports/${r.id}/rouvrir`, { commentaire: 'x' }); await ok('chef', 'POST', `/rapports/${r.id}/rouvrir`, { commentaire: 'Erreur de date' }); assert.equal((await ok('agent', 'GET', semaine + '&version=2')).document.lignes.length, 4); assert.ok((await ok('agent', 'GET', semaine)).peutSoumettre);
});
test('le rapport mensuel passe par le chef puis le directeur et reste figé', async () => {
  const m = '/rapports?type=mois&date=2027-01-13'; await ok('collegue', 'POST', '/rapports/soumettre', { type: 'mois', date: '2027-01-13' }); let r = await ok('collegue', 'GET', m); assert.equal(r.document.periode, 'DU 01 AU 31 JANVIER 2027'); assert.deepEqual(r.circuit.map((c: any) => c.nom), ['Exemple Chef', 'Exemple Directeur']); await refuse(403, 'directeur', 'POST', `/rapports/${r.id}/decision`, { decision: 'valider' });
  assert.equal((await ok('chef', 'POST', `/rapports/${r.id}/decision`, { decision: 'valider' })).etat, 'soumis'); assert.equal((await ok('directeur', 'POST', `/rapports/${r.id}/decision`, { decision: 'valider' })).etat, 'valide');
  const g = (await ok('admin', 'GET', '/moi')).reglages; g.rapport.colonnes[0].libelle = 'Activité'; g.rapport.colonnes.find((c: any) => c.cle === 'duree').visible = true; g.circuit.semaine = 0; await ok('admin', 'PUT', '/parametres', g);
  assert.equal((await ok('collegue', 'GET', m)).document.colonnes[0].libelle, 'Activité réalisée'); r = await ok('collegue', 'GET', semaine); assert.equal(r.document.colonnes[0].libelle, 'Activité'); assert.equal(r.document.colonnes.length, 5); assert.equal((await ok('collegue', 'POST', '/rapports/soumettre', { type: 'semaine', date: '2027-01-04' })).etat, 'valide');
});
test('absences et jours fériés ne sont pas des oublis', async () => {
  const manque = async () => (await ok('collegue', 'GET', '/rapports?type=semaine&date=2027-01-20')).indicateurs.manquants as string[]; assert.equal((await manque()).length, 5); await ok('collegue', 'POST', '/absences', { debut: '2027-01-18', fin: '2027-01-19', motif: 'Congé' }); await ok('admin', 'POST', '/feries', { jour: '2027-01-20', nom: 'Férié d’essai' }); assert.deepEqual(await manque(), ['2027-01-21', '2027-01-22']); await refuse(400, 'collegue', 'POST', '/absences', { debut: '2027-01-19', fin: '2027-01-18', motif: 'x' });
});
test('planning : prévoir, confier, faire arriver dans la journée', async () => {
  const id = async (q: string) => (await ok(q, 'GET', '/moi')).id as string, agent = await id('agent'), b = { activite: 'Réseau et serveurs', intitule: 'Tester la sauvegarde', prevue: '2027-01-27', echeance: '2027-01-28' }, liste = async (q: string, x = '') => (await ok(q, 'GET', '/planning?debut=2027-01-25&fin=2027-01-31' + x)).taches;
  await refuse(403, 'agent', 'POST', '/planning', { ...b, agentId: await id('collegue') }); await refuse(400, 'chef', 'POST', '/planning', { ...b, agentId: agent, prevue: '2027-01-20' }); await refuse(400, 'chef', 'POST', '/planning', { ...b, agentId: agent, echeance: '2027-01-26' }); const t = (await ok('chef', 'POST', '/planning', { ...b, agentId: agent })).id;
  const vue = (await liste('agent')).find((x: any) => x.tacheId === t); assert.equal(vue.confieePar, 'Exemple Chef'); assert.equal(vue.statut, 'a_faire'); assert.ok((await liste('chef', '&agent=equipe')).some((x: any) => x.tacheId === t)); assert.ok(!(await liste('collegue')).some((x: any) => x.tacheId === t)); await refuse(403, 'collegue', 'DELETE', '/planning/' + t);
  const jour = async (j: string) => (await ok('agent', 'GET', '/jour?date=' + j)).aReprendre.some((x: any) => x.tacheId === t); assert.equal(await jour('2027-01-26'), false); assert.equal(await jour('2027-01-27'), true); await ok('chef', 'PUT', '/planning/' + t, { ...b, agentId: agent, prevue: '2027-01-25' }); assert.equal(await jour('2027-01-25'), true);
  await ok('agent', 'PUT', '/taches/' + t, { jour: '2027-01-25', statut: 'en_cours', minutes: 30 }); await refuse(409, 'chef', 'DELETE', '/planning/' + t); assert.equal((await liste('agent')).find((x: any) => x.tacheId === t).statut, 'en_cours');
});
test('fichiers Word et PDF', async () => { for (const [f, s] of [['docx', 'PK'], ['pdf', '%PDF']]) assert.equal((await ok('agent', 'GET', `/rapports/fichier/${f}?type=semaine&date=2027-01-13`)).subarray(0, s.length).toString(), s); });
test('utilisateurs : mot de passe provisoire, montée de droits, désactivation', async () => {
  const o = await ok('admin', 'GET', '/organisation'), div = o.entites.find((e: any) => e.type === 'division').id, u = { nom: 'Nouvel Agent', email: 'nouveau@essai.cd', role: 'AGENT', entiteId: div }; const { id, motDePasse } = await ok('admin', 'POST', '/utilisateurs', u); await refuse(409, 'admin', 'POST', '/utilisateurs', u);
  await ok('nouveau', 'POST', '/connexion', { email: u.email, motDePasse }); await refuse(403, 'nouveau', 'GET', '/jour?date=2027-01-25'); await ok('nouveau', 'POST', '/moi/mot-de-passe', { ancien: motDePasse, motDePasse: 'mon-mot-de-passe' }); await ok('nouveau', 'GET', '/jour?date=2027-01-25');
  await ok('admin', 'POST', '/roles', { nom: 'Gestionnaire RH', permissions: ['CREER_UTILISATEUR', 'MODIFIER_UTILISATEUR', 'VOIR_UTILISATEURS'] }); await ok('admin', 'PUT', '/utilisateurs/' + id, { ...u, role: 'GESTIONNAIRE_RH' }); await refuse(403, 'nouveau', 'POST', '/utilisateurs', { nom: 'Pirate', email: 'p@essai.cd', role: 'SUPER_ADMIN' }); const adm = (await ok('admin', 'GET', '/moi')).id; await refuse(403, 'nouveau', 'POST', `/utilisateurs/${adm}/mot-de-passe`); await refuse(400, 'admin', 'PUT', '/utilisateurs/' + adm, { nom: 'A', email: 'admin@essai.cd', role: 'AGENT' }); await refuse(400, 'admin', 'PUT', '/roles/SUPER_ADMIN', { nom: 'x', permissions: [] });
  await ok('admin', 'PUT', '/utilisateurs/' + id, { ...u, role: 'AGENT', actif: false }); await refuse(401, 'nouveau', 'GET', '/moi');
});
test('organigramme : pas de boucle, pas de suppression d’une unité occupée', async () => {
  const { entites } = await ok('admin', 'GET', '/organisation'), dg = entites.find((e: any) => e.type === 'direction_generale'), div = entites.find((e: any) => e.nom.includes('Informatique')); await refuse(400, 'admin', 'PUT', '/entites/' + dg.id, { ...dg, parentId: div.id }); await refuse(409, 'admin', 'DELETE', '/entites/' + div.id); await refuse(403, 'chef', 'PUT', '/entites/' + div.id, div);
  const { id } = await ok('admin', 'POST', '/entites', { nom: 'Bureau d’essai', type: 'bureau', parentId: div.id }); await ok('admin', 'DELETE', '/entites/' + id); await refuse(409, 'admin', 'PUT', '/types-entites', { types: [{ code: 'direction', nom: 'Direction' }] });
});
test('activités : un chef gère celles de sa division seulement', async () => { const { entites } = await ok('admin', 'GET', '/organisation'), info = entites.find((e: any) => e.nom.includes('Informatique')).id, rh = entites.find((e: any) => e.nom.includes('Humaines')).id; await ok('chef', 'POST', '/activites', { nom: 'Formation interne', entiteId: info }); await refuse(409, 'chef', 'POST', '/activites', { nom: 'formation interne', entiteId: info }); await refuse(403, 'chef', 'POST', '/activites', { nom: 'Paie', entiteId: rh }); await refuse(403, 'chef', 'POST', '/activites', { nom: 'Générale' }); });
test('le journal garde les actions et ne se modifie pas', async () => { const l = await ok('admin', 'GET', '/journal'); assert.ok(l.some((x: any) => x.action === 'Rapport validé')); await assert.rejects(base.q('delete from journal')); });
