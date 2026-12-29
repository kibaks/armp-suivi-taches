import express, { type NextFunction, type Request, type Response } from 'express';
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { compare, hashSync } from 'bcryptjs';
import { type Base, type Rangee, noter } from './base.ts';
import { Erreur, fabriquer, fabriquerUnite, joursAttendus, joursAttendusDe, lireAvancements, lireAvancementsDe, lireEntites, lirePersonnes, lireReglages, refusSaisie } from './metier.ts';
import { versPdf, versWord } from './exports.ts';
import { STRUCTURE } from './structure.ts';
import { type Avancement, type Entite, type Etape, type Permission, type Reglages, type Statut, type TypeRapport, STATUTS, TOUTES, aujourdhuiA, chemin, circuitDe, decaler, descendants, estDate, indicateurs, perimetre, periodeDe, plus } from '../shared/regles.ts';

export type Options = { base: Base; production?: boolean; codeInstallation?: string; maintenant?: () => Date };
type Moi = { id: string; nom: string; email: string; role: string; roleNom: string; entiteId: string | null; fonction: string; permissions: Permission[]; aChanger: boolean };
declare global { namespace Express { interface Request { moi: Moi } } }

const COOKIE = 'suivi_session', DUREE_H = 12;
export const hacher = (m: string) => { const s = randomBytes(16); return `${s.toString('hex')}:${scryptSync(m, s, 64).toString('hex')}`; };
/** Les comptes repris de Gestion Courrier gardent leur empreinte bcrypt jusqu'à la première connexion réussie. */
const ancien = (h: string) => h.startsWith('$2');
const verifier = async (m: string, h: string) => { if (ancien(h)) return compare(m, h); const [s, k] = h.split(':'); return timingSafeEqual(Buffer.from(k, 'hex'), scryptSync(m, Buffer.from(s, 'hex'), 64)); };
const FAUX = hashSync('mot de passe inexistant', 12), empreinte = (s: string) => createHash('sha256').update(s).digest('hex');
const texte = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const ecart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const provisoire = () => { const l = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from({ length: 12 }, () => l[randomInt(l.length)]).join('').replace(/(.{4})(?=.)/g, '$1-'); };

export function creerApp(o: Options) {
  const { base } = o, now = o.maintenant ?? (() => new Date()), aujourdhui = () => aujourdhuiA(now()), app = express(), api = express.Router();
  app.disable('x-powered-by'); if (o.production) app.set('trust proxy', 1);
  app.use((_q, r, n) => { r.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', ...(o.production ? { 'Strict-Transport-Security': 'max-age=31536000', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'" } : {}) }); n(); });
  app.use('/api', api);
  api.use((_q, r, n) => { r.set('Cache-Control', 'no-store'); n(); });
  // Une page d'un autre site ne peut pas ajouter cet en-tête : cela bloque les demandes envoyées à l'insu de l'utilisateur.
  api.use((q, _r, n) => { if (!['GET', 'HEAD'].includes(q.method) && q.get('X-Demande') !== '1') throw new Erreur(403, 'Demande refusée.'); n(); });
  api.use(express.json({ limit: '200kb' }));

  const essais = new Map<string, { n: number; fin: number }>();
  const freiner = (cle: string, max: number) => { const t = Date.now(), e = essais.get(cle); if (essais.size > 5000) for (const [k, v] of essais) if (v.fin < t) essais.delete(k); if (!e || e.fin < t) essais.set(cle, { n: 1, fin: t + 15 * 60e3 }); else if (++e.n > max) throw new Erreur(429, 'Trop d’essais. Réessayez dans 15 minutes.'); };

  // --- Session
  const jeton = (q: Request) => /(?:^|;\s*)suivi_session=([^;]+)/.exec(q.headers.cookie ?? '')?.[1];
  const options = { httpOnly: true, sameSite: 'lax' as const, secure: !!o.production, path: '/' };
  const ouvrirSession = async (r: Response, id: string) => { const j = randomBytes(32).toString('base64url'); await base.q('delete from sessions where expire_le<$1', [now()]); await base.q('insert into sessions values($1,$2,$3)', [empreinte(j), id, new Date(now().getTime() + DUREE_H * 3600e3)]); r.cookie(COOKIE, j, { ...options, maxAge: DUREE_H * 3600e3 }); };
  const lireMoi = async (q: Request): Promise<Moi | null> => {
    const j = jeton(q); if (!j) return null;
    const u = (await base.q('select u.*,r.nom role_nom,r.permissions from sessions s join utilisateurs u on u.id=s.utilisateur_id join roles r on r.code=u.role where s.empreinte=$1 and s.expire_le>$2 and u.actif', [empreinte(j), now()]))[0];
    return u ? { id: u.id, nom: u.nom, email: u.email, role: u.role, roleNom: u.role_nom, entiteId: u.entite_id, fonction: u.fonction, permissions: u.permissions, aChanger: u.a_changer } : null;
  };
  const motDePasse = (v: unknown) => { const m = String(v ?? ''); if (m.length < 10 || m.length > 200) throw new Erreur(400, 'Choisissez un mot de passe d’au moins 10 caractères.', { motDePasse: 'Au moins 10 caractères' }); return m; };
  const courriel = (v: unknown) => { const e = texte(v).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Erreur(400, 'Vérifiez l’adresse e-mail.', { email: 'Adresse e-mail non valable' }); return e; };
  const exiger = (v: string, champ: string, message: string) => { if (!v) throw new Erreur(400, message, { [champ]: message }); return v; };

  api.get('/etat', async (_q, r) => { const g = await lireReglages(base); r.json({ installe: !!(await base.q('select 1 from utilisateurs limit 1')).length, code: !!o.production, organisation: g.organisation }); });
  api.post('/installation', async (q, r) => {
    freiner('installation:' + q.ip, 10);
    if (o.production && (!o.codeInstallation || texte(q.body.code) !== o.codeInstallation)) throw new Erreur(403, 'Le code d’installation n’est pas le bon.', { code: 'Code incorrect' });
    const nom = exiger(texte(q.body.nom), 'nom', 'Indiquez votre nom.'), email = courriel(q.body.email), mdp = hacher(motDePasse(q.body.motDePasse)), ids = new Map<string, string>();
    const id = await base.tx(async t => {
      await t.q('select pg_advisory_xact_lock(26121)');
      if ((await t.q('select 1 from utilisateurs limit 1')).length) throw new Erreur(409, 'L’application est déjà installée. Connectez-vous.');
      const u = (await t.q("insert into utilisateurs(nom,email,mot_de_passe,role) values($1,$2,$3,'SUPER_ADMIN') returning id", [nom, email, mdp]))[0]; if (q.body.structure) for (const [cle, nomUnite, type, parent] of STRUCTURE) ids.set(cle, (await t.q('insert into entites(nom,type,parent_id,ordre) values($1,$2,$3,$4) returning id', [nomUnite, type, parent ? ids.get(parent) : null, ids.size]))[0].id);
      await noter(t, { id: u.id, nom }, 'Installation de l’application'); return u.id as string;
    });
    await ouvrirSession(r, id); r.status(201).json({ ok: true });
  });
  api.post('/connexion', async (q, r) => {
    const email = texte(q.body.email).toLowerCase(); freiner('ip:' + q.ip, 60); freiner('compte:' + email, 8);
    const u = (await base.q('select id,mot_de_passe,actif from utilisateurs where email=$1', [email]))[0], saisi = String(q.body.motDePasse ?? '').slice(0, 200), bon = await verifier(saisi, u?.mot_de_passe ?? FAUX);
    // Un refus prend toujours le même temps, pour ne pas révéler quels comptes existent.
    if (!bon && u && !ancien(u.mot_de_passe)) await compare(saisi, FAUX);
    if (!u || !bon || !u.actif) throw new Erreur(401, 'E-mail ou mot de passe incorrect.');
    if (ancien(u.mot_de_passe)) await base.q('update utilisateurs set mot_de_passe=$2 where id=$1 and mot_de_passe=$3', [u.id, hacher(saisi), u.mot_de_passe]);
    essais.delete('compte:' + email); await ouvrirSession(r, u.id); r.json({ ok: true });
  });
  api.post('/deconnexion', async (q, r) => { const j = jeton(q); if (j) await base.q('delete from sessions where empreinte=$1', [empreinte(j)]); r.clearCookie(COOKIE, options); r.json({ ok: true }); });

  // --- À partir d'ici, il faut être connecté.
  api.use(async (q, _r, n) => { const m = await lireMoi(q); if (!m) throw new Erreur(401, 'Connectez-vous pour continuer.'); q.moi = m; if (m.aChanger && !['/moi', '/moi/mot-de-passe'].includes(q.path)) throw new Erreur(403, 'Choisissez d’abord votre mot de passe personnel.'); n(); });
  const peut = (m: Moi, p: Permission) => m.permissions.includes(p);
  const droit = (...l: Permission[]) => (q: Request, _r: Response, n: NextFunction) => { if (!l.some(p => peut(q.moi, p))) throw new Erreur(403, 'Votre rôle ne permet pas cette action.'); n(); };
  const saisir = droit('SAISIR_TACHES');

  api.get('/moi', async (q, r) => {
    const [reglages, entites, personnes] = [await lireReglages(base), await lireEntites(base), await lirePersonnes(base)], equipe = perimetre(entites, personnes, q.moi.id);
    r.json({ ...q.moi, reglages, aujourdhui: aujourdhui(), encadre: equipe.size > 0 || entites.some(e => e.actif && e.responsableId === q.moi.id) || peut(q.moi, 'VOIR_TOUS_RAPPORTS'), partout: peut(q.moi, 'MODIFIER_PARAMETRES'), unites: entites.filter(e => e.actif && e.responsableId === q.moi.id).map(e => ({ id: e.id, nom: e.nom })), aValider: (await enAttente(q.moi)).length });
  });
  api.post('/moi/mot-de-passe', async (q, r) => {
    freiner('mdp:' + q.moi.id, 10); const u = (await base.q('select mot_de_passe from utilisateurs where id=$1', [q.moi.id]))[0];
    if (!await verifier(String(q.body.ancien ?? '').slice(0, 200), u.mot_de_passe)) throw new Erreur(400, 'Le mot de passe actuel n’est pas le bon.', { ancien: 'Mot de passe incorrect' });
    await base.q('update utilisateurs set mot_de_passe=$2,a_changer=false where id=$1', [q.moi.id, hacher(motDePasse(q.body.motDePasse))]);
    await base.q('delete from sessions where utilisateur_id=$1 and empreinte<>$2', [q.moi.id, empreinte(jeton(q)!)]); r.json({ ok: true });
  });

  // --- Saisie du jour
  const jourDe = (v: unknown) => { if (!estDate(v)) throw new Erreur(400, 'La date n’est pas valable.'); return v; };
  const verifierJour = async (b: Base, m: Moi, j: string, g: Reglages) => { const raison = await refusSaisie(b, m.id, j, aujourdhui(), g, ecart); if (raison) throw new Erreur(409, raison); };
  /** Les activités proposées : celles de l'organisation entière et celles des unités de la personne. */
  const activitesPour = async (m: { entiteId: string | null }, b: Base = base) => { const ids = chemin(await lireEntites(b), m.entiteId).map(e => e.id); return b.q('select id,nom from activites where actif and (entite_id is null or entite_id=any($1)) order by nom', [ids]); };

  api.get('/jour', saisir, async (q, r) => {
    const j = jourDe(q.query.date), g = await lireReglages(base), m = q.moi;
    const ouvertes = await base.q(`select t.id "tacheId",t.activite_id "activiteId",c.nom activite,t.intitule,t.permanente,t.echeance::text echeance,t.prevue::text prevue,case when t.cree_par<>t.utilisateur_id then p.nom end "confieePar",d.jour::text "dernierJour",d.statut,d.resultat,d.observation from taches t join activites c on c.id=t.activite_id left join utilisateurs p on p.id=t.cree_par
      left join lateral (select * from avancements a where a.tache_id=t.id and a.jour<$2 order by a.jour desc limit 1) d on true
      where t.utilisateur_id=$1 and t.creee_jour<=$2 and (t.prevue is null or t.prevue<=$2) and not exists(select 1 from avancements a where a.tache_id=t.id and a.jour=$2)
      and (d.statut is null or d.statut in ('en_cours','bloquee') or (t.permanente and d.statut='terminee')) order by d.jour desc nulls last,t.prevue nulls last,t.cree_le`, [m.id, j]);
    const raison = await refusSaisie(base, m.id, j, aujourdhui(), g, ecart), absence = (await base.q('select motif from absences where utilisateur_id=$1 and $2::date between debut and fin', [m.id, j]))[0], ferie = (await base.q('select nom from feries where jour=$1', [j]))[0];
    const manquants = (await joursAttendus(base, m.id, plus(aujourdhui(), -g.saisie.joursRattrapage), plus(aujourdhui(), -1), g)), saisis = new Set((await lireAvancements(base, m.id, plus(aujourdhui(), -g.saisie.joursRattrapage), aujourdhui())).map(a => a.jour));
    const sem = periodeDe('semaine', j), notes = new Set((await lireAvancements(base, m.id, sem.debut, sem.fin)).map(a => a.jour)), closes = new Set((await base.q('select jour::text j from jours_clos where utilisateur_id=$1 and jour between $2 and $3', [m.id, sem.debut, sem.fin])).map(x => x.j)), prevus = await joursAttendus(base, m.id, sem.debut, sem.fin, g);
    const etatSemaine = (await base.q("select etat from rapports where utilisateur_id=$1 and entite_id is null and type='semaine' and debut=$2 order by version desc limit 1", [m.id, sem.debut]))[0]?.etat ?? 'brouillon';
    r.json({ semaine: Array.from({ length: 7 }, (_, i) => plus(sem.debut, i)).filter(d => g.calendrier.joursOuvres.includes(new Date(d).getUTCDay()) || notes.has(d)).map(d => ({ jour: d, etat: closes.has(d) ? 'clos' : notes.has(d) ? 'saisi' : !prevus.includes(d) ? 'libre' : d >= aujourdhui() ? 'futur' : 'manquant' })), etatSemaine, date: j, raison, absence: absence?.motif ?? null, ferie: ferie?.nom ?? null, clos: !!(await base.q('select 1 from jours_clos where utilisateur_id=$1 and jour=$2', [m.id, j])).length, taches: await lireAvancements(base, m.id, j, j), aReprendre: ouvertes, activites: await activitesPour(m), oublies: manquants.filter(x => !saisis.has(x)) });
  });

  const lireSaisie = (b: Rangee, g: Reglages) => {
    const statut = b.statut as Statut, observation = texte(b.observation, 1000), resultat = texte(b.resultat, 1000), minutes = Math.round(Number(b.minutes ?? 0));
    if (!STATUTS.includes(statut)) throw new Erreur(400, 'Choisissez un statut.', { statut: 'Choisissez un statut' });
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) throw new Erreur(400, 'La durée doit être comprise entre 0 et 24 heures.', { minutes: 'Durée non valable' });
    if (g.saisie.duree === 'obligatoire' && !minutes) throw new Erreur(400, 'Indiquez la durée.', { minutes: 'Indiquez la durée' });
    if (statut === 'bloquee' && !observation) throw new Erreur(400, 'Dites ce qui bloque et ce qu’il faut pour avancer.', { observation: 'Dites ce qui bloque' });
    if (statut === 'annulee' && !observation) throw new Erreur(400, 'Dites pourquoi la tâche est annulée.', { observation: 'Donnez le motif' });
    if (statut === 'terminee' && g.saisie.resultatObligatoire && !resultat) throw new Erreur(400, 'Indiquez le résultat obtenu.', { resultat: 'Indiquez le résultat' });
    return { statut, observation, resultat, minutes: g.saisie.duree === 'non' ? 0 : minutes };
  };
  const poser = async (b: Base, tache: string, j: string, s: ReturnType<typeof lireSaisie>, qui: string) => {
    await b.q('insert into avancements(tache_id,jour,statut,resultat,observation,minutes,en_retard) values($1,$2,$3,$4,$5,$6,$7) on conflict(tache_id,jour) do update set statut=excluded.statut,resultat=excluded.resultat,observation=excluded.observation,minutes=excluded.minutes,modifie_le=now()', [tache, j, s.statut, s.resultat, s.observation, s.minutes, j < aujourdhui()]);
    const total = Number((await b.q('select coalesce(sum(a.minutes),0) m from avancements a join taches t on t.id=a.tache_id where t.utilisateur_id=$1 and a.jour=$2', [qui, j]))[0].m);
    if (total > 1440) throw new Erreur(400, 'Le total de la journée dépasse 24 heures.', { minutes: 'Plus de 24 heures dans la journée' });
  };
  /** Trouve l'activité choisie, ou crée celle que l'agent vient d'écrire si les réglages le permettent. */
  const trouverActivite = async (b: Base, m: { id: string; entiteId: string | null }, corps: Rangee, g: Reglages): Promise<string> => {
    if (uuid(corps.activiteId)) { if ((await activitesPour(m, b)).some(a => a.id === corps.activiteId)) return corps.activiteId; throw new Erreur(400, 'Cette activité n’est plus proposée. Choisissez-en une autre.', { activite: 'Choisissez une activité' }); }
    const nom = exiger(texte(corps.activite, 160), 'activite', 'Choisissez une activité.'), deja = (await activitesPour(m, b)).find(a => a.nom.toLowerCase() === nom.toLowerCase());
    if (deja) return deja.id; if (!g.saisie.activitesLibres) throw new Erreur(400, 'Choisissez une activité de la liste.', { activite: 'Choisissez dans la liste' });
    return (await b.q('insert into activites(nom,entite_id,cree_par) values($1,$2,$3) on conflict do nothing returning id', [nom, m.entiteId, m.id]))[0]?.id ?? (await b.q('update activites set actif=true where lower(nom)=lower($1) and entite_id is not distinct from $2 returning id', [nom, m.entiteId]))[0].id;
  };
  const maTache = async (b: Base, m: Moi, id: unknown) => { const t = uuid(id) && (await b.q('select id,activite_id,creee_jour::text creee_jour,echeance::text echeance from taches where id=$1 and utilisateur_id=$2', [id, m.id]))[0]; if (!t) throw new Erreur(404, 'Cette tâche n’existe plus.'); return t as Rangee; };
  const rouvrirJour = (b: Base, m: Moi, j: string) => b.q('delete from jours_clos where utilisateur_id=$1 and jour=$2', [m.id, j]);
  // Un même verrou pour la saisie et l'envoi : une journée ne peut pas changer pendant que son rapport part.
  const verrouiller = (b: Base, id: string) => b.q('select pg_advisory_xact_lock(26122, hashtext($1))', [id]);

  api.post('/taches', saisir, async (q, r) => {
    const g = await lireReglages(base), j = jourDe(q.body.jour), intitule = exiger(texte(q.body.intitule, 300), 'intitule', 'Décrivez la tâche en une phrase.'), aFaire = q.body.statut === 'a_faire', s = aFaire ? null : lireSaisie(q.body, g), echeance = g.saisie.echeance && q.body.echeance ? jourDe(q.body.echeance) : null;
    const id = await base.tx(async t => {
      await verrouiller(t, q.moi.id); await verifierJour(t, q.moi, j, g); const act = await trouverActivite(t, q.moi, q.body, g);
      const n = (await t.q('insert into taches(utilisateur_id,activite_id,intitule,permanente,echeance,creee_jour,cree_par) values($1,$2,$3,$4,$5,$6,$1) returning id', [q.moi.id, act, intitule, !!q.body.permanente, echeance, j]))[0].id;
      if (s) { await poser(t, n, j, s, q.moi.id); await rouvrirJour(t, q.moi, j); } return n;
    }); r.status(201).json({ id });
  });
  api.put('/taches/:id', saisir, async (q, r) => {
    const g = await lireReglages(base), j = jourDe(q.body.jour), s = lireSaisie(q.body, g);
    await base.tx(async t => {
      await verrouiller(t, q.moi.id); const tache = await maTache(t, q.moi, q.params.id); if (j < tache.creee_jour) throw new Erreur(400, 'Cette tâche a été créée après ce jour.'); await verifierJour(t, q.moi, j, g);
      if (q.body.intitule !== undefined) await t.q('update taches set intitule=$2,activite_id=$3,permanente=$4,echeance=$5 where id=$1', [tache.id, exiger(texte(q.body.intitule, 300), 'intitule', 'Décrivez la tâche en une phrase.'), q.body.activiteId === tache.activite_id ? tache.activite_id : await trouverActivite(t, q.moi, q.body, g), !!q.body.permanente, !g.saisie.echeance ? tache.echeance : q.body.echeance ? jourDe(q.body.echeance) : null]);
      await poser(t, tache.id, j, s, q.moi.id); await rouvrirJour(t, q.moi, j);
    }); r.json({ ok: true });
  });
  api.delete('/taches/:id', saisir, async (q, r) => {
    const g = await lireReglages(base), j = jourDe(q.query.jour);
    await base.tx(async t => { await verrouiller(t, q.moi.id); const tache = await maTache(t, q.moi, q.params.id); await verifierJour(t, q.moi, j, g); await t.q('delete from avancements where tache_id=$1 and jour=$2', [tache.id, j]); if (!(await t.q('select 1 from avancements where tache_id=$1 limit 1', [tache.id])).length) await t.q('delete from taches where id=$1', [tache.id]); await rouvrirJour(t, q.moi, j); });
    r.json({ ok: true });
  });
  api.post('/jour/clore', saisir, async (q, r) => {
    const j = jourDe(q.body.date), g = await lireReglages(base);
    await base.tx(async t => { await verrouiller(t, q.moi.id); await verifierJour(t, q.moi, j, g); if (!(await lireAvancements(t, q.moi.id, j, j)).length) throw new Erreur(400, 'Notez au moins une tâche avant de clore la journée.'); await t.q('insert into jours_clos(utilisateur_id,jour) values($1,$2) on conflict do nothing', [q.moi.id, j]); }); r.json({ ok: true });
  });

  // --- Planning : prévoir ses tâches, ou en confier aux personnes de son périmètre.
  const planifie = async (m: Moi, id: unknown) => {
    const personnes = await lirePersonnes(base), a = personnes.find(p => p.id === (id || m.id)); if (!a?.actif) throw new Erreur(400, 'Choisissez une personne active.', { agentId: 'Choisissez une personne' });
    if (!(await base.q("select 1 from utilisateurs u join roles r on r.code=u.role where u.id=$1 and r.permissions @> '[\"SAISIR_TACHES\"]'::jsonb", [a.id])).length) throw new Erreur(400, 'Cette personne ne saisit pas de tâches.', { agentId: 'Ne saisit pas de tâches' });
    if (a.id !== m.id && !perimetre(await lireEntites(base), personnes, m.id).has(a.id)) throw new Erreur(403, 'Vous ne pouvez confier une tâche qu’aux personnes de votre périmètre.', { agentId: 'Hors de votre périmètre' }); return a;
  };
  api.use('/planning', async (_q, _r, n) => { if (!(await lireReglages(base)).modules.planning) throw new Erreur(404, 'Le planning n’est pas activé.'); n(); });
  api.get('/planning', async (q, r) => {
    const debut = jourDe(q.query.debut), fin = jourDe(q.query.fin); if (fin < debut || ecart(debut, fin) > 62) throw new Erreur(400, 'Choisissez une période de deux mois au plus.');
    const personnes = await lirePersonnes(base), vus = peut(q.moi, 'VOIR_TOUS_RAPPORTS') ? new Set(personnes.map(p => p.id)) : perimetre(await lireEntites(base), personnes, q.moi.id), qui = q.query.agent === 'equipe' ? [...vus] : [(await agentVisible(q.moi, q.query.agent)).id];
    const taches = await base.q(`select t.id "tacheId",t.utilisateur_id "agentId",u.nom agent,t.activite_id "activiteId",c.nom activite,t.intitule,t.permanente,t.prevue::text prevue,t.echeance::text echeance,coalesce(t.prevue,t.creee_jour)::text debut,case when t.cree_par<>t.utilisateur_id then p.nom end "confieePar",coalesce(d.statut,'a_faire') statut,d.jour::text "dernierJour"
      from taches t join utilisateurs u on u.id=t.utilisateur_id join activites c on c.id=t.activite_id left join utilisateurs p on p.id=t.cree_par left join lateral (select statut,jour from avancements a where a.tache_id=t.id order by jour desc limit 1) d on true
      where t.utilisateur_id=any($1) and not t.permanente and coalesce(t.prevue,t.creee_jour)<=$3 and greatest(coalesce(t.prevue,t.creee_jour),t.echeance,d.jour)>=$2 order by debut,u.nom,t.cree_le`, [qui, debut, fin]);
    const saisissent = new Set((await base.q("select u.id from utilisateurs u join roles r on r.code=u.role where u.actif and r.permissions @> '[\"SAISIR_TACHES\"]'::jsonb")).map(u => u.id)), eq = perimetre(await lireEntites(base), personnes, q.moi.id);
    r.json({ taches: taches.map(t => ({ ...t, enRetard: !!t.echeance && t.echeance < aujourdhui() && !['terminee', 'annulee'].includes(t.statut), modifiable: t.statut === 'a_faire' && (t.agentId === q.moi.id || eq.has(t.agentId)) })), equipe: personnes.filter(p => saisissent.has(p.id) && (eq.has(p.id) || p.id === q.moi.id)).map(p => ({ id: p.id, nom: p.nom })), feries: await base.q('select jour::text jour,nom from feries where jour between $1 and $2', [debut, fin]), activites: await activitesPour(q.moi) });
  });
  const lirePlan = (b: Rangee) => {
    const intitule = exiger(texte(b.intitule, 300), 'intitule', 'Décrivez la tâche en une phrase.'), prevue = jourDe(b.prevue), echeance = b.echeance ? jourDe(b.echeance) : null; if (prevue < aujourdhui()) throw new Erreur(400, 'Une tâche se prévoit à partir d’aujourd’hui.', { prevue: 'Date déjà passée' }); if (echeance && echeance < prevue) throw new Erreur(400, 'L’échéance doit venir après le début prévu.', { echeance: 'Avant le début' }); return { intitule, prevue, echeance };
  };
  api.post('/planning', async (q, r) => {
    const g = await lireReglages(base), p = lirePlan(q.body), a = await planifie(q.moi, q.body.agentId);
    const id = await base.tx(async t => (await t.q('insert into taches(utilisateur_id,activite_id,intitule,echeance,prevue,creee_jour,cree_par) values($1,$2,$3,$4,$5,$6,$7) returning id', [a.id, await trouverActivite(t, { id: q.moi.id, entiteId: a.entiteId }, q.body, g), p.intitule, p.echeance, p.prevue, aujourdhui(), q.moi.id]))[0].id);
    if (a.id !== q.moi.id) await noter(base, q.moi, 'Tâche confiée', `${a.nom} : ${p.intitule}`); r.status(201).json({ id });
  });
  /** À appeler avant la transaction : la tâche appartient-elle à moi ou à mon périmètre ? */
  const controleCible = async (m: Moi, id: unknown) => { const t = uuid(id) && (await base.q('select utilisateur_id from taches where id=$1', [id]))[0]; if (!t) throw new Erreur(404, 'Cette tâche n’existe plus.'); await planifie(m, t.utilisateur_id); };
  const planModifiable = async (b: Base, id: unknown) => { const t = uuid(id) && (await b.q('select * from taches where id=$1 for update', [id]))[0]; if (!t) throw new Erreur(404, 'Cette tâche n’existe plus.'); if ((await b.q('select 1 from avancements where tache_id=$1 limit 1', [id])).length) throw new Erreur(409, 'Cette tâche est commencée : elle se met à jour dans la journée de l’agent.'); return t as Rangee; };
  api.put('/planning/:id', async (q, r) => { const g = await lireReglages(base), p = lirePlan(q.body), a = await planifie(q.moi, q.body.agentId); await controleCible(q.moi, q.params.id); await base.tx(async t => { const x = await planModifiable(t, q.params.id); await t.q('update taches set utilisateur_id=$2,activite_id=$3,intitule=$4,echeance=$5,prevue=$6 where id=$1', [x.id, a.id, q.body.activiteId === x.activite_id && a.id === x.utilisateur_id ? x.activite_id : await trouverActivite(t, { id: q.moi.id, entiteId: a.entiteId }, q.body, g), p.intitule, p.echeance, p.prevue]); }); r.json({ ok: true }); });
  api.delete('/planning/:id', async (q, r) => { await controleCible(q.moi, q.params.id); await base.tx(async t => { const x = await planModifiable(t, q.params.id); await t.q('delete from taches where id=$1', [x.id]); }); r.json({ ok: true }); });

  api.get('/absences', saisir, async (q, r) => { r.json(await base.q('select id,debut::text debut,fin::text fin,motif from absences where utilisateur_id=$1 order by debut desc limit 100', [q.moi.id])); });
  api.post('/absences', saisir, async (q, r) => {
    const debut = jourDe(q.body.debut), fin = jourDe(q.body.fin), motif = exiger(texte(q.body.motif), 'motif', 'Indiquez le motif.'); if (fin < debut) throw new Erreur(400, 'La fin doit venir après le début.', { fin: 'Avant la date de début' }); if (ecart(debut, fin) > 366) throw new Erreur(400, 'Une absence ne peut pas dépasser un an.', { fin: 'Plus d’un an' });
    await base.q('insert into absences(utilisateur_id,debut,fin,motif) values($1,$2,$3,$4)', [q.moi.id, debut, fin, motif]); await noter(base, q.moi, 'Absence déclarée', `${debut} au ${fin}, ${motif}`); r.status(201).json({ ok: true });
  });
  api.delete('/absences/:id', saisir, async (q, r) => { if (!uuid(q.params.id)) throw new Erreur(404, 'Absence introuvable.'); const a = (await base.q('delete from absences where id=$1 and utilisateur_id=$2 returning debut::text d,fin::text f', [q.params.id, q.moi.id]))[0]; if (a) await noter(base, q.moi, 'Absence retirée', `${a.d} au ${a.f}`); r.json({ ok: true }); });

  // --- Rapports. Un rapport porte soit sur une personne, soit sur une unité de l'organigramme.
  type Sujet = { agent: Awaited<ReturnType<typeof lirePersonnes>>[number]; unite: null } | { agent: null; unite: Entite };
  const surCircuit = async (m: Moi, sujet: string) => (await base.q("select 1 from rapports where coalesce(entite_id,utilisateur_id)=$1 and etat='soumis' and circuit @> $2::jsonb limit 1", [sujet, JSON.stringify([{ id: m.id }])])).length > 0;
  const agentVisible = async (m: Moi, id: unknown) => {
    const personnes = await lirePersonnes(base), a = personnes.find(p => p.id === (id || m.id)); if (!a) throw new Erreur(404, 'Cette personne n’existe pas.');
    if (a.id === m.id || peut(m, 'VOIR_TOUS_RAPPORTS') || perimetre(await lireEntites(base), personnes, m.id).has(a.id) || await surCircuit(m, a.id)) return a;
    throw new Erreur(403, 'Cette personne n’est pas dans votre périmètre.');
  };
  /** Les unités dont la personne a la charge, avec leurs sous-unités. */
  const unitesDe = (entites: Entite[], m: Moi) => new Set(entites.filter(e => e.actif && e.responsableId === m.id).flatMap(e => [...descendants(entites, e.id)]));
  const uniteVisible = async (m: Moi, id: unknown) => {
    const entites = await lireEntites(base), u = entites.find(e => e.id === id); if (!u) throw new Erreur(404, 'Cette unité n’existe pas.');
    if (peut(m, 'VOIR_TOUS_RAPPORTS') || unitesDe(entites, m).has(u.id) || await surCircuit(m, u.id)) return u; throw new Erreur(403, 'Cette unité n’est pas dans votre périmètre.');
  };
  const lireSujet = async (m: Moi, v: Rangee): Promise<Sujet> => v.unite ? { agent: null, unite: await uniteVisible(m, v.unite) } : { agent: await agentVisible(m, v.agent), unite: null };
  const lirePeriode = (v: Rangee) => { const type = v.type as TypeRapport; if (!['jour', 'semaine', 'mois'].includes(type)) throw new Erreur(400, 'Ce type de rapport n’existe pas.'); return periodeDe(type, jourDe(v.date)); };
  const prochaine = (x: Rangee): Etape | undefined => (x.circuit as Etape[]).find(e => !e.decision);
  const peutDecider = (m: Moi, x: Rangee) => x.etat === 'soumis' && x.utilisateur_id !== m.id && (prochaine(x)?.id === m.id || peut(m, 'VALIDER_PARTOUT'));
  const COLS = 'id,utilisateur_id,entite_id,type,debut::text debut,fin::text fin,version,etat,circuit,document,indicateurs,commentaire,commente_par,soumis_le,valide_le';
  /** Les personnes qui valideront : on remonte l'organigramme depuis l'unité de l'agent, ou depuis l'unité du rapport. */
  const circuitPour = async (auteur: { id: string; entiteId: string | null }, unite: Entite | null, type: TypeRapport, g: Reglages) => { const personnes = await lirePersonnes(base), a = personnes.find(p => p.id === auteur.id)!; return circuitDe(await lireEntites(base), personnes, { ...a, entiteId: unite ? unite.id : a.entiteId }, unite ? g.circuit.unite : g.circuit[type]); };
  const complet = async (m: Moi, v: Rangee) => {
    const p = lirePeriode(v), { agent, unite } = await lireSujet(m, v), g = await lireReglages(base), personnes = await lirePersonnes(base), chef = unite && personnes.find(x => x.id === unite.responsableId), sujet = (unite ?? agent)!;
    const versions = await base.q(`select ${COLS} from rapports where coalesce(entite_id,utilisateur_id)=$1 and type=$2 and debut=$3 order by version desc`, [sujet.id, p.type, p.debut]), x = v.version ? versions.find(y => y.version === Number(v.version)) : versions[0]; if (v.version && !x) throw new Erreur(404, 'Cette version n’existe pas.');
    // Un rapport envoyé ou validé garde le texte enregistré à ce moment-là. Sinon il est recalculé.
    const fige = x && (['soumis', 'valide'].includes(x.etat) || v.version) && x.document, f: { document: any; indicateurs?: any } = fige ? { document: x.document, indicateurs: x.indicateurs } : unite ? await fabriquerUnite(base, unite, chef?.nom ?? '', p, g, aujourdhui()) : await fabriquer(base, agent, p, g, aujourdhui());
    const auteur = unite ? chef : agent, mien = auteur?.id === m.id, libre = !(x && ['soumis', 'valide'].includes(x.etat)), dernier = !!x && x === versions[0];
    return { document: f.document, type: p.type, debut: p.debut, fin: p.fin, agent: agent && { id: agent.id, nom: agent.nom }, unite: unite && { id: unite.id, nom: unite.nom, responsable: chef?.nom ?? null }, etat: x?.etat ?? 'brouillon', id: x?.id ?? null, version: x?.version ?? null, versions: versions.filter(y => y.document).map(y => ({ version: y.version, etat: y.etat, le: y.valide_le ?? y.soumis_le })), circuit: x?.circuit ?? [], commentaire: x?.commentaire ?? '', commentePar: x?.commente_par ?? '',
      prevu: auteur ? await circuitPour(auteur, unite, p.type, g) : [], peutSoumettre: mien && (!!unite || peut(m, 'SAISIR_TACHES')) && (!!unite || p.type !== 'jour' || g.circuit.jour > 0) && p.debut <= aujourdhui() && libre && f.document.lignes.length > 0, peutDecider: dernier && peutDecider(m, x), peutRouvrir: dernier && x.etat === 'valide' && !mien && ((x.circuit as Etape[]).some(e => e.id === m.id) || peut(m, 'VALIDER_PARTOUT')) };
  };
  api.get('/rapports', async (q, r) => { r.json(await complet(q.moi, q.query)); });
  api.get('/rapports/fichier/:format', async (q, r) => {
    const c = await complet(q.moi, q.query), f = q.params.format; if (f !== 'docx' && f !== 'pdf') throw new Erreur(404, 'Ce format n’existe pas.');
    const nom = `Rapport ${c.type === 'jour' ? 'journalier' : c.type === 'semaine' ? 'hebdomadaire' : 'mensuel'} ${c.debut} ${(c.unite ?? c.agent)!.nom}.${f}`, fichier = f === 'docx' ? await versWord(c.document) : await versPdf(c.document);
    r.set({ 'Content-Type': f === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `attachment; filename="rapport-${c.debut}.${f}"; filename*=UTF-8''${encodeURIComponent(nom)}` }); r.send(fichier);
  });
  api.post('/rapports/soumettre', async (q, r) => {
    const p = lirePeriode(q.body), g = await lireReglages(base), unite = q.body.unite ? await uniteVisible(q.moi, q.body.unite) : null;
    if (unite && unite.responsableId !== q.moi.id) throw new Erreur(403, 'Seul le responsable de l’unité envoie son rapport.'); if (!unite && !peut(q.moi, 'SAISIR_TACHES')) throw new Erreur(403, 'Votre rôle ne permet pas cette action.');
    if (p.debut > aujourdhui()) throw new Erreur(400, 'Cette période n’a pas encore commencé.'); if (!unite && p.type === 'jour' && !g.circuit.jour) throw new Erreur(400, 'Le rapport journalier ne demande pas de validation : il suffit de clore la journée.');
    const agent = (await lirePersonnes(base)).find(x => x.id === q.moi.id)!, sujet = unite?.id ?? agent.id, circuit = await circuitPour(agent, unite, p.type, g);
    // Au sommet de l'organigramme, il n'y a plus personne au-dessus : le rapport d'unité est validé par son auteur.
    if (!unite && g.circuit[p.type] && !circuit.length) throw new Erreur(409, 'Aucun responsable n’est défini au-dessus de vous dans l’organigramme. Prévenez l’administrateur.');
    const etat = await base.tx(async t => {
      await verrouiller(t, sujet);
      const der = (await t.q('select version,etat from rapports where coalesce(entite_id,utilisateur_id)=$1 and type=$2 and debut=$3 order by version desc limit 1', [sujet, p.type, p.debut]))[0]; if (der && ['soumis', 'valide'].includes(der.etat)) throw new Erreur(409, 'Ce rapport est déjà envoyé.');
      const f: { document: any; indicateurs?: any } = unite ? await fabriquerUnite(t, unite, agent.nom, p, g, aujourdhui()) : await fabriquer(t, agent, p, g, aujourdhui()); if (!f.document.lignes.length) throw new Erreur(400, 'Aucune tâche n’est notée sur cette période.'); const e = circuit.length ? 'soumis' : 'valide';
      await t.q('insert into rapports(utilisateur_id,entite_id,type,debut,fin,version,etat,circuit,document,indicateurs,soumis_le,valide_le) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [agent.id, unite?.id ?? null, p.type, p.debut, p.fin, (der?.version ?? 0) + 1, e, JSON.stringify(circuit), JSON.stringify(f.document), f.indicateurs ? JSON.stringify(f.indicateurs) : null, now(), circuit.length ? null : now()]);
      await noter(t, q.moi, 'Rapport envoyé', `${unite ? unite.nom + ', ' : ''}${p.type}, ${p.debut}, version ${(der?.version ?? 0) + 1}`); return e;
    }); r.status(201).json({ etat });
  });
  api.post('/rapports/:id/decision', async (q, r) => {
    const commentaire = texte(q.body.commentaire, 1000), renvoi = q.body.decision === 'renvoyer'; if (!renvoi && q.body.decision !== 'valider') throw new Erreur(400, 'Choisissez de valider ou de renvoyer.'); if (renvoi && !commentaire) throw new Erreur(400, 'Dites ce qui doit être corrigé.', { commentaire: 'Dites ce qui doit être corrigé' }); if (!uuid(q.params.id)) throw new Erreur(404, 'Rapport introuvable.');
    const etat = await base.tx(async t => {
      const x = (await t.q('select * from rapports where id=$1 for update', [q.params.id]))[0]; if (!x) throw new Erreur(404, 'Rapport introuvable.'); if (x.etat !== 'soumis') throw new Erreur(409, 'Une décision a déjà été prise sur ce rapport.'); if (!peutDecider(q.moi, x)) throw new Erreur(403, 'Ce n’est pas à vous de décider à cette étape.');
      const c = x.circuit as Etape[], e = prochaine(x); let suite = 'renvoye';
      if (!renvoi) { if (e) Object.assign(e, { decision: 'valide', par: q.moi.nom, le: now().toISOString() }); suite = c.some(y => !y.decision) ? 'soumis' : 'valide'; }
      await t.q('update rapports set etat=$2,circuit=$3,commentaire=$4,commente_par=$5,valide_le=$6 where id=$1', [x.id, suite, JSON.stringify(c), commentaire, commentaire ? q.moi.nom : '', suite === 'valide' ? now() : null]);
      await noter(t, q.moi, renvoi ? 'Rapport renvoyé' : 'Rapport validé', `${x.type}, ${x.id}${commentaire ? ' : ' + commentaire : ''}`); return suite;
    }); r.json({ etat });
  });
  api.post('/rapports/:id/rouvrir', async (q, r) => {
    const commentaire = exiger(texte(q.body.commentaire, 1000), 'commentaire', 'Dites pourquoi le rapport est rouvert.'); if (!uuid(q.params.id)) throw new Erreur(404, 'Rapport introuvable.');
    await base.tx(async t => {
      const x = (await t.q('select r.*,(select max(version) from rapports y where coalesce(y.entite_id,y.utilisateur_id)=coalesce(r.entite_id,r.utilisateur_id) and y.type=r.type and y.debut=r.debut) derniere from rapports r where id=$1 for update', [q.params.id]))[0]; if (!x || x.etat !== 'valide' || x.version !== x.derniere) throw new Erreur(409, 'Seule la dernière version validée peut être rouverte.');
      if (x.utilisateur_id === q.moi.id || !((x.circuit as Etape[]).some(e => e.id === q.moi.id) || peut(q.moi, 'VALIDER_PARTOUT'))) throw new Erreur(403, 'Seule une personne qui a validé ce rapport peut le rouvrir.');
      await t.q("update rapports set etat='rouvert',commentaire=$2,commente_par=$3 where id=$1", [x.id, commentaire, q.moi.nom]); await noter(t, q.moi, 'Rapport rouvert', `${x.type}, ${x.id} : ${commentaire}`);
    }); r.json({ ok: true });
  });

  // --- Reporting : réservé aux responsables, sur leur périmètre.
  const enAttente = async (m: Moi) => (await base.q(`select r.id,r.utilisateur_id,r.entite_id,r.type,r.debut::text debut,r.fin::text fin,r.etat,r.circuit,r.soumis_le,u.nom,e.nom unite from rapports r join utilisateurs u on u.id=r.utilisateur_id left join entites e on e.id=r.entite_id where r.etat='soumis' order by r.soumis_le`)).filter(x => x.utilisateur_id !== m.id && prochaine(x)?.id === m.id);
  api.get('/pilotage', async (q, r) => {
    const g = await lireReglages(base), entites = (await lireEntites(base)).filter(e => e.actif), personnes = await lirePersonnes(base), tout = peut(q.moi, 'VOIR_TOUS_RAPPORTS'), miennes = tout ? new Set(entites.map(e => e.id)) : unitesDe(entites, q.moi);
    if (!miennes.size) throw new Erreur(403, 'Le reporting est réservé aux responsables d’unité.');
    const unites = entites.filter(e => miennes.has(e.id)), racine = (q.query.unite ? unites.find(e => e.id === q.query.unite) : undefined) ?? unites.find(e => e.responsableId === q.moi.id) ?? unites.find(e => !e.parentId || !miennes.has(e.parentId))!; if (q.query.unite && racine.id !== q.query.unite) throw new Erreur(403, 'Cette unité n’est pas dans votre périmètre.');
    const p = periodeDe(q.query.type === 'mois' ? 'mois' : 'semaine', q.query.date ? jourDe(q.query.date) : aujourdhui()), dans = descendants(entites, racine.id), saisissent = new Set((await base.q("select u.id from utilisateurs u join roles r on r.code=u.role where u.actif and r.permissions @> '[\"SAISIR_TACHES\"]'::jsonb")).map(u => u.id)), gens = personnes.filter(x => x.entiteId && dans.has(x.entiteId) && saisissent.has(x.id)), ids = gens.map(x => x.id);
    let debutHisto = p; for (let i = 0; i < 5; i++) debutHisto = decaler(debutHisto, -1);
    const [histo, attendus, clos, etats, etatsU] = [await lireAvancementsDe(base, ids, debutHisto.debut, p.fin), await joursAttendusDe(base, ids, p.debut, p.fin, g), await base.q('select utilisateur_id u,jour::text j from jours_clos where utilisateur_id=any($1) and jour between $2 and $3', [ids, p.debut, p.fin]),
      await base.q('select distinct on (utilisateur_id) utilisateur_id u,etat from rapports where utilisateur_id=any($1) and entite_id is null and type=$2 and debut=$3 order by utilisateur_id,version desc', [ids, p.type, p.debut]), await base.q('select distinct on (entite_id) entite_id e,etat from rapports where entite_id=any($1) and type=$2 and debut=$3 order by entite_id,version desc', [[...dans], p.type, p.debut])];
    const de = (id: string, x: { debut: string; fin: string }): Avancement[] => histo.get(id)!.filter(a => a.jour >= x.debut && a.jour <= x.fin), auj = aujourdhui(), closes = new Set(clos.map(c => c.u + c.j));
    const membres = gens.map(x => { const l = de(x.id, p), i = indicateurs(l, p, attendus.get(x.id) ?? [], auj), notes = new Set(l.map(a => a.jour)), att = attendus.get(x.id) ?? [], der = new Map(l.map(a => [a.tacheId, a]));
      return { id: x.id, nom: x.nom, fonction: x.fonction, entiteId: x.entiteId!, taches: i.taches, terminees: i.terminees, bloquees: i.bloquees, retards: i.retards, saisis: att.filter(j => j <= auj && notes.has(j)).length, attendus: att.filter(j => j < auj || (j === auj && notes.has(j))).length, etat: etats.find(e => e.u === x.id)?.etat ?? 'brouillon',
        jours: p.type === 'semaine' ? Array.from({ length: 7 }, (_, n) => plus(p.debut, n)).filter(d => g.calendrier.joursOuvres.includes(new Date(d).getUTCDay()) || notes.has(d)).map(d => ({ jour: d, etat: closes.has(x.id + d) ? 'clos' : notes.has(d) ? 'saisi' : !att.includes(d) ? 'libre' : d >= auj ? 'futur' : 'manquant' })) : [], blocages: [...der.values()].filter(a => a.statut === 'bloquee').map(a => ({ tache: a.intitule, motif: a.observation, jour: a.jour })), statuts: [...der.values()].map(a => a.statut) }; });
    const somme = (l: typeof membres, k: 'taches' | 'terminees' | 'bloquees' | 'retards' | 'saisis' | 'attendus') => l.reduce((n, x) => n + x[k], 0);
    const evolution: { debut: string; terminees: number; taches: number }[] = []; for (let x = debutHisto; x.debut <= p.debut; x = decaler(x, 1)) { const i = ids.map(id => indicateurs(de(id, x), x, [], auj)); evolution.push({ debut: x.debut, terminees: i.reduce((n, y) => n + y.terminees, 0), taches: i.reduce((n, y) => n + y.taches, 0) }); }
    r.json({ ...p, unite: { id: racine.id, nom: racine.nom, type: racine.type, responsable: personnes.find(x => x.id === racine.responsableId)?.nom ?? null, mienne: racine.responsableId === q.moi.id, etat: etatsU.find(e => e.e === racine.id)?.etat ?? 'brouillon' }, unites: unites.map(e => ({ id: e.id, nom: e.nom, niveau: chemin(unites, e.id).length - 1 })),
      synthese: { personnes: membres.length, taches: somme(membres, 'taches'), terminees: somme(membres, 'terminees'), bloquees: somme(membres, 'bloquees'), retards: somme(membres, 'retards'), saisis: somme(membres, 'saisis'), attendus: somme(membres, 'attendus'), valides: membres.filter(x => x.etat === 'valide').length }, statuts: STATUTS.map(s => ({ statut: s, n: membres.reduce((n, x) => n + x.statuts.filter(y => y === s).length, 0) })), evolution,
      sousUnites: entites.filter(e => e.parentId === racine.id).map(e => { const d = descendants(entites, e.id), l = membres.filter(x => d.has(x.entiteId)); return { id: e.id, nom: e.nom, responsable: personnes.find(x => x.id === e.responsableId)?.nom ?? null, personnes: l.length, taches: somme(l, 'taches'), terminees: somme(l, 'terminees'), saisis: somme(l, 'saisis'), attendus: somme(l, 'attendus'), etat: etatsU.find(x => x.e === e.id)?.etat ?? 'brouillon' }; }),
      membres: membres.map(({ statuts, ...x }) => ({ ...x, unite: entites.find(e => e.id === x.entiteId)?.nom ?? '' })), aValider: (await enAttente(q.moi)).map(x => ({ id: x.id, agent: x.entite_id ? null : x.utilisateur_id, unite: x.entite_id, nom: x.unite ?? x.nom, par: x.nom, type: x.type, debut: x.debut, fin: x.fin, soumisLe: x.soumis_le })) });
  });

  // --- Organigramme et administration
  /** Chacun voit et gère son périmètre. Les unités supérieures restent visibles pour situer la sienne. Null : toute l'organisation. */
  const partout = (m: Moi) => peut(m, 'MODIFIER_PARAMETRES'), gerees = async (m: Moi) => partout(m) ? null : unitesDe(await lireEntites(base), m);
  api.get('/organisation', droit('VOIR_DEPARTEMENTS'), async (q, r) => {
    const toutes = await lireEntites(base), tout = partout(q.moi) || peut(q.moi, 'VOIR_TOUS_RAPPORTS'), miennes = unitesDe(toutes, q.moi), visibles = new Set(tout ? toutes.map(e => e.id) : [...miennes, ...chemin(toutes, q.moi.entiteId).map(e => e.id), ...[...miennes].flatMap(i => chemin(toutes, i).map(e => e.id))]), entites = toutes.filter(e => visibles.has(e.id)), chefs = new Set(entites.map(e => e.responsableId));
    const l = (await lirePersonnes(base)).filter(p => p.actif && (tout || p.id === q.moi.id || chefs.has(p.id) || (p.entiteId && miennes.has(p.entiteId)))), gerable = partout(q.moi) ? toutes.map(e => e.id) : [...miennes];
    r.json({ entites, personnes: l.map(({ email, ...p }) => ({ ...p, email: tout || miennes.has(p.entiteId ?? '') || p.id === q.moi.id ? email : '' })), types: await base.q('select code,nom,ordre from types_entites order by ordre,nom'), roles: await base.q('select code,nom,permissions from roles order by nom'), gerees: gerable, dirigees: partout(q.moi) ? [] : toutes.filter(e => e.responsableId === q.moi.id && !(e.parentId && miennes.has(e.parentId))).map(e => e.id) });
  });
  /** Un responsable modifie les sous-unités de son périmètre, pas sa propre unité ni ce qui est au-dessus. */
  const controleUnite = async (m: Moi, parent: string | null, id?: string) => { const g = await gerees(m); if (!g) return; const e = id ? (await lireEntites(base)).find(x => x.id === id) : null; if (id && !(e?.parentId && g.has(e.parentId))) throw new Erreur(403, 'Votre unité se modifie au niveau supérieur. Vous gérez ses sous-unités.'); if (!parent || !g.has(parent)) throw new Erreur(403, 'Choisissez une unité de votre périmètre.', { parentId: 'Hors de votre périmètre' }); };
  const lireEntite = async (b: Rangee, id?: string) => {
    const nom = exiger(texte(b.nom), 'nom', 'Donnez un nom à l’unité.'), type = texte(b.type, 60), parent = b.parentId || null, resp = b.responsableId || null, entites = await lireEntites(base);
    if (!(await base.q('select 1 from types_entites where code=$1', [type])).length) throw new Erreur(400, 'Choisissez un type d’unité.', { type: 'Choisissez un type' });
    if (parent && !entites.some(e => e.id === parent)) throw new Erreur(400, 'L’unité supérieure n’existe pas.', { parentId: 'Unité inconnue' }); if (id && parent && descendants(entites, id).has(parent)) throw new Erreur(400, 'Une unité ne peut pas dépendre d’elle-même ou de l’une de ses sous-unités.', { parentId: 'Rattachement impossible' });
    if (resp && !(await lirePersonnes(base)).some(p => p.id === resp && p.actif)) throw new Erreur(400, 'Le responsable choisi n’est pas un compte actif.', { responsableId: 'Compte inactif' });
    return [nom, type, texte(b.description, 500), parent, resp, Math.max(0, Math.round(Number(b.ordre)) || 0), b.actif !== false];
  };
  api.post('/entites', droit('MODIFIER_DEPARTEMENT'), async (q, r) => { await controleUnite(q.moi, q.body.parentId || null); const v = await lireEntite(q.body), e = (await base.q('insert into entites(nom,type,description,parent_id,responsable_id,ordre,actif) values($1,$2,$3,$4,$5,$6,$7) returning id', v))[0]; await noter(base, q.moi, 'Unité créée', String(v[0])); r.status(201).json(e); });
  api.put('/entites/:id', droit('MODIFIER_DEPARTEMENT'), async (q, r) => { const id = String(q.params.id); if (!uuid(id)) throw new Erreur(404, 'Unité introuvable.'); await controleUnite(q.moi, q.body.parentId || null, id); const v = await lireEntite(q.body, id); if (!(await base.q('update entites set nom=$1,type=$2,description=$3,parent_id=$4,responsable_id=$5,ordre=$6,actif=$7 where id=$8 returning id', [...v, id])).length) throw new Erreur(404, 'Unité introuvable.'); await noter(base, q.moi, 'Unité modifiée', String(v[0])); r.json({ ok: true }); });
  api.delete('/entites/:id', droit('SUPPRIMER_DEPARTEMENT'), async (q, r) => {
    if (!uuid(q.params.id)) throw new Erreur(404, 'Unité introuvable.'); if (!partout(q.moi)) await controleUnite(q.moi, (await lireEntites(base)).find(e => e.id === q.params.id)?.parentId ?? null, String(q.params.id)); const n = (await base.q('select (select count(*) from entites where parent_id=$1)::int s,(select count(*) from utilisateurs where entite_id=$1)::int u,(select count(*) from activites where entite_id=$1)::int a', [q.params.id]))[0];
    if (n.s || n.u || n.a) throw new Erreur(409, `Cette unité contient encore ${[n.s && `${n.s} sous-unité(s)`, n.u && `${n.u} personne(s)`, n.a && `${n.a} activité(s)`].filter(Boolean).join(', ')}. Déplacez-les ou désactivez l’unité.`);
    const e = (await base.q('delete from entites where id=$1 returning nom', [q.params.id]))[0]; if (e) await noter(base, q.moi, 'Unité supprimée', e.nom); r.json({ ok: true });
  });

  api.get('/utilisateurs', droit('VOIR_UTILISATEURS'), async (q, r) => { const l = await lirePersonnes(base), tous = partout(q.moi) || peut(q.moi, 'VOIR_TOUS_RAPPORTS'), vus = perimetre(await lireEntites(base), l, q.moi.id); r.json(l.filter(p => tous || vus.has(p.id) || p.id === q.moi.id)); });
  const lireUtilisateur = async (m: Moi, b: Rangee) => {
    const nom = exiger(texte(b.nom), 'nom', 'Indiquez le nom.'), email = courriel(b.email), role = (await base.q('select code,permissions from roles where code=$1', [texte(b.role, 60)]))[0], entite = b.entiteId || null; if (!role) throw new Erreur(400, 'Choisissez un rôle.', { role: 'Choisissez un rôle' });
    // Personne ne peut donner un droit qu'il n'a pas lui-même. Le droit de saisir ses tâches ne compte pas.
    if ((role.permissions as Permission[]).some(p => p !== 'SAISIR_TACHES' && !peut(m, p))) throw new Erreur(403, 'Ce rôle donne des droits que vous n’avez pas.', { role: 'Rôle au-dessus du vôtre' });
    if (entite && !(uuid(entite) && (await base.q('select 1 from entites where id=$1', [entite])).length)) throw new Erreur(400, 'Cette unité n’existe pas.', { entiteId: 'Unité inconnue' });
    const g = await gerees(m); if (g && b.id !== m.id && !(entite && g.has(entite))) throw new Erreur(403, 'Choisissez une unité de votre périmètre.', { entiteId: 'Hors de votre périmètre' }); return { nom, email, role: role.code as string, entite, fonction: texte(b.fonction) };
  };
  const doublon = (e: any): never => { if (e?.code === '23505') throw new Erreur(409, 'Cette adresse e-mail est déjà utilisée.', { email: 'Déjà utilisée' }); throw e; };
  const cible = async (m: Moi, id: unknown) => { const u = uuid(id) && (await base.q('select u.*,r.permissions from utilisateurs u join roles r on r.code=u.role where u.id=$1', [id]))[0]; if (!u) throw new Erreur(404, 'Utilisateur introuvable.'); if ((u.permissions as Permission[]).some(p => p !== 'SAISIR_TACHES' && !peut(m, p))) throw new Erreur(403, 'Ce compte a des droits que vous n’avez pas.'); const g = await gerees(m); if (g && !(u.entite_id && g.has(u.entite_id) && u.id !== m.id)) throw new Erreur(403, 'Cette personne n’est pas dans votre périmètre.'); return u as Rangee; };
  api.post('/utilisateurs', droit('CREER_UTILISATEUR'), async (q, r) => { const u = await lireUtilisateur(q.moi, q.body), mdp = provisoire(), id = (await base.q('insert into utilisateurs(nom,email,mot_de_passe,role,entite_id,fonction,a_changer) values($1,$2,$3,$4,$5,$6,true) returning id', [u.nom, u.email, hacher(mdp), u.role, u.entite, u.fonction]).catch(doublon))[0].id; await noter(base, q.moi, 'Utilisateur créé', `${u.nom}, ${u.role}`); r.status(201).json({ id, motDePasse: mdp }); });
  api.put('/utilisateurs/:id', droit('MODIFIER_UTILISATEUR'), async (q, r) => {
    const a = await cible(q.moi, q.params.id), u = await lireUtilisateur(q.moi, q.body), actif = q.body.actif !== false; if (a.id === q.moi.id && (u.role !== a.role || !actif)) throw new Erreur(400, 'Vous ne pouvez pas changer votre propre rôle ni désactiver votre compte.');
    await base.tx(async t => { await t.q('update utilisateurs set nom=$2,email=$3,role=$4,entite_id=$5,fonction=$6,actif=$7 where id=$1', [a.id, u.nom, u.email, u.role, u.entite, u.fonction, actif]).catch(doublon); if (!actif) await t.q('delete from sessions where utilisateur_id=$1', [a.id]); await noter(t, q.moi, actif === a.actif ? 'Utilisateur modifié' : actif ? 'Compte réactivé' : 'Compte désactivé', `${u.nom}, ${u.role}`); }); r.json({ ok: true });
  });
  api.post('/utilisateurs/:id/mot-de-passe', droit('MODIFIER_UTILISATEUR'), async (q, r) => { const a = await cible(q.moi, q.params.id), mdp = provisoire(); if (a.id === q.moi.id) throw new Erreur(400, 'Changez votre mot de passe depuis Mon compte.'); await base.q('update utilisateurs set mot_de_passe=$2,a_changer=true where id=$1', [a.id, hacher(mdp)]); await base.q('delete from sessions where utilisateur_id=$1', [a.id]); await noter(base, q.moi, 'Mot de passe réinitialisé', a.nom); r.json({ motDePasse: mdp }); });

  api.get('/roles', droit('MODIFIER_ROLE', 'MODIFIER_UTILISATEUR', 'CREER_UTILISATEUR'), async (_q, r) => { r.json(await base.q('select r.code,r.nom,r.permissions,(select count(*) from utilisateurs u where u.role=r.code)::int comptes from roles r order by r.nom')); });
  const lireRole = (m: Moi, b: Rangee) => { const l = (Array.isArray(b.permissions) ? b.permissions : []).filter((p: any): p is Permission => TOUTES.includes(p)); if (l.some(p => p !== 'SAISIR_TACHES' && !peut(m, p))) throw new Erreur(403, 'Vous ne pouvez pas donner un droit que vous n’avez pas.'); return { nom: exiger(texte(b.nom, 80), 'nom', 'Donnez un nom au rôle.'), permissions: [...new Set(l)] }; };
  api.post('/roles', droit('MODIFIER_ROLE'), async (q, r) => { const x = lireRole(q.moi, q.body), code = x.nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''); exiger(code, 'nom', 'Le nom doit contenir des lettres.'); if ((await base.q('select 1 from roles where code=$1', [code])).length) throw new Erreur(409, 'Un rôle porte déjà ce nom.', { nom: 'Nom déjà pris' }); await base.q('insert into roles values($1,$2,$3)', [code, x.nom, JSON.stringify(x.permissions)]); await noter(base, q.moi, 'Rôle créé', x.nom); r.status(201).json({ code }); });
  api.put('/roles/:code', droit('MODIFIER_ROLE'), async (q, r) => { if (q.params.code === 'SUPER_ADMIN') throw new Erreur(400, 'Le super administrateur garde tous ses droits, pour que l’application reste réglable.'); if (q.params.code === q.moi.role) throw new Erreur(400, 'Vous ne pouvez pas changer les droits de votre propre rôle.'); const x = lireRole(q.moi, q.body); if (!(await base.q('update roles set nom=$2,permissions=$3 where code=$1 returning code', [q.params.code, x.nom, JSON.stringify(x.permissions)])).length) throw new Erreur(404, 'Rôle introuvable.'); await noter(base, q.moi, 'Rôle modifié', x.nom); r.json({ ok: true }); });
  api.delete('/roles/:code', droit('MODIFIER_ROLE'), async (q, r) => { if (q.params.code === 'SUPER_ADMIN') throw new Erreur(400, 'Ce rôle ne peut pas être supprimé.'); if ((await base.q('select 1 from utilisateurs where role=$1 limit 1', [q.params.code])).length) throw new Erreur(409, 'Des comptes utilisent encore ce rôle.'); await base.q('delete from roles where code=$1', [q.params.code]); await noter(base, q.moi, 'Rôle supprimé', String(q.params.code)); r.json({ ok: true }); });

  api.put('/types-entites', droit('MODIFIER_PARAMETRES'), async (q, r) => {
    const l = (Array.isArray(q.body.types) ? q.body.types : []).slice(0, 40).map((t: Rangee) => ({ code: texte(t.code, 60), nom: exiger(texte(t.nom, 80), 'nom', 'Chaque type doit avoir un nom.') }));
    await base.tx(async t => { const garde: string[] = []; for (const [i, x] of l.entries()) { const code = x.code || x.nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'); await t.q('insert into types_entites values($1,$2,$3) on conflict(code) do update set nom=excluded.nom,ordre=excluded.ordre', [code, x.nom, i]); garde.push(code); } const utilises = await t.q('select distinct y.nom from entites e join types_entites y on y.code=e.type where not e.type=any($1)', [garde]); if (utilises.length) throw new Erreur(409, `Des unités utilisent encore : ${utilises.map(u => u.nom).join(', ')}.`); await t.q('delete from types_entites where not code=any($1)', [garde]); await noter(t, q.moi, 'Types d’unités modifiés'); }); r.json({ ok: true });
  });
  api.get('/activites', droit('MODIFIER_ACTIVITES', 'MODIFIER_PARAMETRES'), async (q, r) => { const u = await gerees(q.moi); r.json((await base.q('select a.id,a.nom,a.actif,a.entite_id "entiteId",e.nom unite,(select count(*) from taches t where t.activite_id=a.id)::int taches from activites a left join entites e on e.id=a.entite_id order by a.nom')).filter(a => !u || (a.entiteId && u.has(a.entiteId)))); });
  const lireActivite = async (m: Moi, b: Rangee) => { const u = await gerees(m), entite = b.entiteId || null; if (entite && !uuid(entite)) throw new Erreur(400, 'Cette unité n’existe pas.'); if (u && !(entite && u.has(entite))) throw new Erreur(403, 'Choisissez une unité dont vous êtes responsable.', { entiteId: 'Hors de votre périmètre' }); return [exiger(texte(b.nom, 160), 'nom', 'Donnez un nom à l’activité.'), entite, b.actif !== false]; };
  const dejaActivite = (e: any): never => { if (e?.code === '23505') throw new Erreur(409, 'Cette activité existe déjà pour cette unité.', { nom: 'Existe déjà' }); throw e; };
  api.post('/activites', droit('MODIFIER_ACTIVITES', 'MODIFIER_PARAMETRES'), async (q, r) => { const v = await lireActivite(q.moi, q.body); await base.q('insert into activites(nom,entite_id,actif) values($1,$2,$3)', v).catch(dejaActivite); r.status(201).json({ ok: true }); });
  api.put('/activites/:id', droit('MODIFIER_ACTIVITES', 'MODIFIER_PARAMETRES'), async (q, r) => { if (!uuid(q.params.id)) throw new Erreur(404, 'Activité introuvable.'); const a = (await base.q('select entite_id "entiteId",nom from activites where id=$1', [q.params.id]))[0]; if (!a) throw new Erreur(404, 'Activité introuvable.'); await lireActivite(q.moi, a); await base.q('update activites set nom=$1,entite_id=$2,actif=$3 where id=$4', [...await lireActivite(q.moi, q.body), q.params.id]).catch(dejaActivite); r.json({ ok: true }); });

  api.get('/feries', droit('MODIFIER_PARAMETRES'), async (_q, r) => { r.json(await base.q('select jour::text jour,nom from feries order by jour')); });
  api.post('/feries', droit('MODIFIER_PARAMETRES'), async (q, r) => { await base.q('insert into feries values($1,$2) on conflict(jour) do update set nom=excluded.nom', [jourDe(q.body.jour), exiger(texte(q.body.nom), 'nom', 'Donnez un nom à ce jour.')]); r.status(201).json({ ok: true }); });
  api.delete('/feries/:jour', droit('MODIFIER_PARAMETRES'), async (q, r) => { await base.q('delete from feries where jour=$1', [jourDe(q.params.jour)]); r.json({ ok: true }); });

  api.put('/parametres', droit('MODIFIER_PARAMETRES'), async (q, r) => {
    const v = q.body as Reglages, a = await lireReglages(base), entier = (x: unknown, min: number, max: number, nom: string) => { const n = Number(x); if (!Number.isInteger(n) || n < min || n > max) throw new Erreur(400, `${nom} : choisissez un nombre entre ${min} et ${max}.`); return n; }, couleur = (x: unknown) => { if (!/^#[0-9a-f]{6}$/i.test(String(x))) throw new Erreur(400, 'Une couleur n’est pas valable.'); return String(x); };
    const colonnes = a.rapport.colonnes.map(c => c.cle), recues = Array.isArray(v?.rapport?.colonnes) ? v.rapport.colonnes : []; if (recues.length !== colonnes.length || new Set(recues.map(c => c.cle)).size !== colonnes.length || recues.some(c => !colonnes.includes(c.cle))) throw new Erreur(400, 'Les colonnes du rapport ne sont pas complètes.'); if (!recues.some(c => c.visible)) throw new Erreur(400, 'Gardez au moins une colonne dans le rapport.');
    if (!String(v.rapport.titre).includes('{periode}') || !String(v.rapport.titre).includes('{nom}')) throw new Erreur(400, 'Le titre doit contenir {periode} et {nom}.', { titre: 'Gardez {periode} et {nom}' }); const ouvres = [...new Set((v.calendrier?.joursOuvres ?? []).map(Number))].filter(n => n >= 0 && n <= 6).sort(); if (!ouvres.length) throw new Erreur(400, 'Choisissez au moins un jour ouvré.');
    const n: Reglages = {
      organisation: { nom: exiger(texte(v.organisation.nom), 'nomOrganisation', 'Indiquez le nom de l’organisation.'), sigle: texte(v.organisation.sigle, 30), ville: texte(v.organisation.ville, 80) },
      rapport: { titre: texte(v.rapport.titre, 200), signature: texte(v.rapport.signature, 200), colonnes: recues.map(c => ({ cle: c.cle, libelle: exiger(texte(c.libelle, 60), 'colonnes', 'Chaque colonne doit avoir un titre.'), largeur: entier(c.largeur, 5, 80, 'Largeur de colonne'), visible: !!c.visible })), entete: (v.rapport.entete ?? []).map(x => texte(x, 60)).slice(0, 10), couleurEntete: couleur(v.rapport.couleurEntete), couleurNom: couleur(v.rapport.couleurNom), reports: !!v.rapport.reports },
      saisie: { duree: ['non', 'facultative', 'obligatoire'].includes(v.saisie.duree) ? v.saisie.duree : 'facultative', echeance: !!v.saisie.echeance, resultatObligatoire: !!v.saisie.resultatObligatoire, activitesLibres: !!v.saisie.activitesLibres, joursRattrapage: entier(v.saisie.joursRattrapage, 0, 60, 'Délai de rattrapage') },
      circuit: { jour: entier(v.circuit.jour, 0, 5, 'Validation'), semaine: entier(v.circuit.semaine, 0, 5, 'Validation'), mois: entier(v.circuit.mois, 0, 5, 'Validation'), unite: entier(v.circuit.unite, 0, 5, 'Validation') }, calendrier: { joursOuvres: ouvres }, statuts: Object.fromEntries(STATUTS.map(s => [s, exiger(texte(v.statuts?.[s], 40), 'statuts', 'Chaque statut doit avoir un nom.')])) as Reglages['statuts'],
      modules: { planning: !!v.modules?.planning },
    };
    await base.q("insert into parametres values('reglages',$1) on conflict(cle) do update set valeur=excluded.valeur", [JSON.stringify(n)]); await noter(base, q.moi, 'Réglages modifiés', (Object.keys(n) as (keyof Reglages)[]).filter(k => JSON.stringify(n[k]) !== JSON.stringify(a[k])).join(', ')); r.json(n);
  });
  api.get('/journal', droit('VOIR_JOURNAL'), async (_q, r) => { r.json(await base.q('select id::int id,fait_le "le",auteur,action,detail from journal order by id desc limit 300')); });

  api.use((_q, _r) => { throw new Erreur(404, 'Cette adresse n’existe pas.'); });
  app.use((e: any, _q: Request, r: Response, _n: NextFunction) => { if (e instanceof Erreur) { r.status(e.code).json({ erreur: e.message, champs: e.champs }); return; } if (e?.type === 'entity.parse.failed' || e?.type === 'entity.too.large') { r.status(400).json({ erreur: 'La demande n’a pas pu être lue.' }); return; } console.error(e); r.status(500).json({ erreur: 'Un problème est survenu. Réessayez.' }); });
  return app;
}
