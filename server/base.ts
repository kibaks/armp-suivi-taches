// Accès à la base : PostgreSQL en production (DATABASE_URL), PostgreSQL embarqué (PGlite) pour l'essai et les tests.
import pg from 'pg';
import { REGLAGES_DEPART, ROLES_DEPART, TYPES_DEPART } from '../shared/regles.ts';

export type Rangee = Record<string, any>;
export type Base = { q: (sql: string, v?: unknown[]) => Promise<Rangee[]>; tx: <T>(f: (b: Base) => Promise<T>) => Promise<T>; fermer: () => Promise<void> };

const SCHEMA = `
create table types_entites(code text primary key, nom text not null, ordre int not null default 0);
create table roles(code text primary key, nom text not null, permissions jsonb not null default '[]');
create table entites(id uuid primary key default gen_random_uuid(), nom text not null, type text not null references types_entites(code), description text not null default '', parent_id uuid references entites(id), responsable_id uuid, ordre int not null default 0, actif boolean not null default true);
create table utilisateurs(id uuid primary key default gen_random_uuid(), nom text not null, email text not null unique, mot_de_passe text not null, role text not null references roles(code), entite_id uuid references entites(id), fonction text not null default '', actif boolean not null default true, a_changer boolean not null default false, cree_le timestamptz not null default now());
alter table entites add constraint entites_responsable foreign key (responsable_id) references utilisateurs(id);
create table sessions(empreinte text primary key, utilisateur_id uuid not null references utilisateurs(id) on delete cascade, expire_le timestamptz not null);
create table activites(id uuid primary key default gen_random_uuid(), nom text not null, entite_id uuid references entites(id), actif boolean not null default true, cree_par uuid references utilisateurs(id));
create unique index activites_unique on activites(coalesce(entite_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(nom));
create table taches(id uuid primary key default gen_random_uuid(), utilisateur_id uuid not null references utilisateurs(id), activite_id uuid not null references activites(id), intitule text not null, permanente boolean not null default false, echeance date, prevue date, creee_jour date not null, cree_par uuid references utilisateurs(id), cree_le timestamptz not null default now());
create index taches_utilisateur on taches(utilisateur_id);
create table avancements(tache_id uuid not null references taches(id) on delete cascade, jour date not null, statut text not null check (statut in ('en_cours','terminee','bloquee','annulee')), resultat text not null default '', observation text not null default '', minutes int not null default 0 check (minutes between 0 and 1440), en_retard boolean not null default false, cree_le timestamptz not null default now(), modifie_le timestamptz not null default now(), primary key(tache_id, jour));
create index avancements_jour on avancements(jour);
create table jours_clos(utilisateur_id uuid not null references utilisateurs(id), jour date not null, clos_le timestamptz not null default now(), primary key(utilisateur_id, jour));
create table absences(id uuid primary key default gen_random_uuid(), utilisateur_id uuid not null references utilisateurs(id), debut date not null, fin date not null, motif text not null, check (fin >= debut));
create index absences_utilisateur on absences(utilisateur_id);
create table feries(jour date primary key, nom text not null);
create table rapports(id uuid primary key default gen_random_uuid(), utilisateur_id uuid not null references utilisateurs(id), entite_id uuid references entites(id), type text not null check (type in ('jour','semaine','mois')), debut date not null, fin date not null, version int not null default 1, etat text not null check (etat in ('soumis','valide','renvoye','rouvert')), circuit jsonb not null default '[]', document jsonb, indicateurs jsonb, commentaire text not null default '', commente_par text not null default '', soumis_le timestamptz not null default now(), valide_le timestamptz);
create unique index rapports_unique on rapports(coalesce(entite_id, utilisateur_id), type, debut, version);
create index rapports_etat on rapports(etat);
create table parametres(cle text primary key, valeur jsonb not null);
create table journal(id bigserial primary key, fait_le timestamptz not null default now(), auteur_id uuid, auteur text not null, action text not null, detail text not null default '');
create function journal_fige() returns trigger language plpgsql as $f$ begin raise exception 'Le journal ne peut pas être modifié'; end $f$;
create trigger journal_fige before update or delete on journal for each row execute function journal_fige();
`;
/** Chaque élément est une évolution du schéma, appliquée une seule fois et dans l'ordre. En ajouter une à la fin, ne jamais modifier les précédentes. */
const EVOLUTIONS = [SCHEMA];

// Jours fériés fixes de la RDC (ordonnance n° 23/042 du 30 mars 2023). La liste se modifie dans l'administration.
const FERIES: [string, string][] = [['01-01', 'Nouvel An'], ['01-04', 'Martyrs de l’indépendance'], ['01-16', 'Héros national Laurent-Désiré Kabila'], ['01-17', 'Héros national Patrice Emery Lumumba'], ['04-06', 'Combat de Simon Kimbangu et conscience africaine'], ['05-01', 'Fête du travail'], ['05-17', 'Journée des Forces armées'], ['06-30', 'Indépendance'], ['08-01', 'Fête des parents'], ['12-25', 'Noël']];

async function installer(b: Base, executer: (t: Base, sql: string) => Promise<unknown>) {
  await b.tx(async t => {
    await t.q('select pg_advisory_xact_lock(26120)');
    await t.q('create table if not exists schema_version(version int primary key)');
    const faite = Number((await t.q('select coalesce(max(version),0) v from schema_version'))[0].v);
    for (let v = faite; v < EVOLUTIONS.length; v++) { await executer(t, EVOLUTIONS[v]); await t.q('insert into schema_version values($1)', [v + 1]); }
    if (faite) return;
    for (const [i, [code, nom]] of TYPES_DEPART.entries()) await t.q('insert into types_entites values($1,$2,$3)', [code, nom, i]);
    for (const r of ROLES_DEPART) await t.q('insert into roles values($1,$2,$3)', [r.code, r.nom, JSON.stringify(r.permissions)]);
    const an = new Date().getUTCFullYear();
    for (const a of [an, an + 1, an + 2]) for (const [j, nom] of FERIES) await t.q('insert into feries values($1,$2)', [`${a}-${j}`, nom]);
    await t.q("insert into parametres values('reglages',$1)", [JSON.stringify(REGLAGES_DEPART)]);
  });
}

export async function ouvrir(url?: string, dossier?: string): Promise<Base> {
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 15000, idleTimeoutMillis: 20000 });
    pool.on('error', e => console.error('Base :', e.message));
    const base: Base = {
      q: async (s, v) => (await pool.query(s, v as any[])).rows, fermer: () => pool.end(),
      tx: async f => {
        const c = await pool.connect();
        try { await c.query('begin'); const b: Base = { q: async (s, v) => (await c.query(s, v as any[])).rows, tx: g => g(b), fermer: async () => {} }; const r = await f(b); await c.query('commit'); return r; }
        catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
      },
    };
    await installer(base, (t, s) => t.q(s)); return base;
  }
  const { PGlite } = await import('@electric-sql/pglite'), db = new PGlite(dossier);
  const dans = (t: any): Base => { const b: Base & { exec: (s: string) => Promise<unknown> } = { q: async (s, v) => (await t.query(s, v as any[])).rows, tx: g => g(b), fermer: async () => {}, exec: s => t.exec(s) }; return b; };
  const base: Base = { q: async (s, v) => (await db.query(s, v as any[])).rows as Rangee[], fermer: () => db.close(), tx: f => db.transaction(async t => f(dans(t))) as any };
  await installer(base, (t, s) => (t as any).exec(s)); return base;
}

export const noter = (b: Base, u: { id: string | null; nom: string }, action: string, detail = '') =>
  b.q('insert into journal(auteur_id,auteur,action,detail) values($1,$2,$3,$4)', [u.id, u.nom, action, detail]);
