// Règles communes au serveur et aux écrans : droits, réglages par défaut, périodes, organigramme et compilation des rapports.

// --- Droits. Les codes reprennent ceux de Gestion Courrier quand la fonction est la même.
export const PERMISSIONS = {
  SAISIR_TACHES: 'Noter ses tâches et produire ses rapports',
  VOIR_TOUS_RAPPORTS: 'Consulter les rapports de toute l’organisation',
  VALIDER_PARTOUT: 'Valider ou renvoyer un rapport à la place d’un responsable',
  VOIR_UTILISATEURS: 'Voir la liste des utilisateurs',
  CREER_UTILISATEUR: 'Créer un utilisateur',
  MODIFIER_UTILISATEUR: 'Modifier un utilisateur ou son mot de passe',
  VOIR_DEPARTEMENTS: 'Voir l’organigramme',
  MODIFIER_DEPARTEMENT: 'Créer, déplacer et modifier les unités',
  SUPPRIMER_DEPARTEMENT: 'Supprimer une unité vide',
  MODIFIER_ROLE: 'Créer et modifier les rôles et leurs droits',
  MODIFIER_ACTIVITES: 'Gérer la liste des activités',
  MODIFIER_PARAMETRES: 'Changer les réglages et les jours fériés',
  VOIR_JOURNAL: 'Lire le journal des actions',
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const TOUTES = Object.keys(PERMISSIONS) as Permission[];

/** Un responsable gère son périmètre : ses personnes, ses sous-unités et ses activités. Le serveur limite chaque droit à ce périmètre. */
const CHEF: Permission[] = ['SAISIR_TACHES', 'VOIR_UTILISATEURS', 'CREER_UTILISATEUR', 'MODIFIER_UTILISATEUR', 'VOIR_DEPARTEMENTS', 'MODIFIER_DEPARTEMENT', 'MODIFIER_ACTIVITES'];
export const ROLES_DEPART: { code: string; nom: string; permissions: Permission[] }[] = [
  { code: 'SUPER_ADMIN', nom: 'Super administrateur', permissions: TOUTES.filter(p => p !== 'SAISIR_TACHES') },
  { code: 'DIRECTEUR_GENERAL', nom: 'Directeur général', permissions: ['VOIR_TOUS_RAPPORTS', 'VALIDER_PARTOUT', 'VOIR_UTILISATEURS', 'VOIR_DEPARTEMENTS', 'VOIR_JOURNAL'] },
  { code: 'DIRECTEUR', nom: 'Directeur', permissions: CHEF },
  { code: 'CHEF_DIVISION', nom: 'Chef de division', permissions: CHEF },
  { code: 'CHEF_SERVICE', nom: 'Chef de service', permissions: CHEF },
  { code: 'CHEF_BUREAU', nom: 'Chef de bureau', permissions: CHEF },
  { code: 'SECRETAIRE', nom: 'Secrétaire', permissions: ['SAISIR_TACHES'] },
  { code: 'AGENT', nom: 'Agent', permissions: ['SAISIR_TACHES'] },
];
export const TYPES_DEPART = [['direction_generale', 'Direction générale'], ['direction', 'Direction'], ['division', 'Division'], ['service', 'Service'], ['sous-service', 'Sous-service'], ['bureau', 'Bureau'], ['cellule', 'Cellule']] as const;

// --- Réglages modifiables dans Administration > Réglages
export type CleColonne = 'activite' | 'agent' | 'tache' | 'resultat' | 'observation' | 'statut' | 'duree';
export type Colonne = { cle: CleColonne; libelle: string; largeur: number; visible: boolean };
export type TypeRapport = 'jour' | 'semaine' | 'mois';
export type Statut = 'en_cours' | 'terminee' | 'bloquee' | 'annulee';
export const STATUTS: Statut[] = ['en_cours', 'terminee', 'bloquee', 'annulee'];
export type Reglages = {
  organisation: { nom: string; sigle: string; ville: string };
  rapport: { titre: string; signature: string; colonnes: Colonne[]; entete: string[]; couleurEntete: string; couleurNom: string; reports: boolean };
  saisie: { duree: 'non' | 'facultative' | 'obligatoire'; echeance: boolean; resultatObligatoire: boolean; activitesLibres: boolean; joursRattrapage: number };
  /** Nombre de niveaux de l'organigramme qui valident. « unite » vaut pour les rapports de division, de direction, etc. */
  circuit: Record<TypeRapport | 'unite', number>;
  calendrier: { joursOuvres: number[] };
  statuts: Record<Statut, string>;
  /** Fonctions facultatives : elles s'allument sans toucher au code. */
  modules: { planning: boolean };
};
export const REGLAGES_DEPART: Reglages = {
  organisation: { nom: 'Autorité de Régulation des Marchés Publics', sigle: 'ARMP', ville: 'Kinshasa' },
  rapport: {
    titre: 'TABLEAU SYNOPTIQUE DES ACTIVITES REALISEES {periode} PAR {nom}',
    signature: 'Fait à {ville}, le {date}',
    colonnes: [
      { cle: 'activite', libelle: 'Activité réalisée', largeur: 26, visible: true },
      { cle: 'agent', libelle: 'Agent(s)', largeur: 17, visible: true },
      { cle: 'tache', libelle: 'Tâche(s) accomplie(s)', largeur: 29, visible: true },
      { cle: 'resultat', libelle: 'Résultat(s) obtenu(s)', largeur: 24, visible: true },
      { cle: 'observation', libelle: 'Observation', largeur: 21, visible: true },
      { cle: 'statut', libelle: 'Statut', largeur: 12, visible: false },
      { cle: 'duree', libelle: 'Durée', largeur: 9, visible: false },
    ],
    entete: ['direction', 'division'], couleurEntete: '#D9E2F3', couleurNom: '#EE0000', reports: true,
  },
  saisie: { duree: 'non', echeance: false, resultatObligatoire: false, activitesLibres: true, joursRattrapage: 5 },
  circuit: { jour: 0, semaine: 1, mois: 1, unite: 1 },
  calendrier: { joursOuvres: [1, 2, 3, 4, 5] },
  statuts: { en_cours: 'En cours', terminee: 'Terminé', bloquee: 'Bloqué', annulee: 'Annulé' },
  modules: { planning: true },
};

// --- Dates : toujours du texte AAAA-MM-JJ, calculé en UTC, pour ne jamais glisser d'un jour.
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const D = (j: string) => new Date(j + 'T00:00:00Z');
export const estDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(D(v).getTime()) && D(v).toISOString().slice(0, 10) === v;
export const plus = (j: string, n: number) => { const d = D(j); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const jourSemaine = (j: string) => D(j).getUTCDay();
export const jours = (debut: string, fin: string) => { const l: string[] = []; for (let j = debut; j <= fin; j = plus(j, 1)) l.push(j); return l; };
export const longue = (j: string) => `${D(j).getUTCDate() === 1 ? '1er' : D(j).getUTCDate()} ${MOIS[D(j).getUTCMonth()]} ${j.slice(0, 4)}`;
export const longueJour = (j: string) => `${JOURS[jourSemaine(j)]} ${longue(j)}`;
/** Le jour à Kinshasa, quelle que soit l'heure du serveur. */
export const aujourdhuiA = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Kinshasa' }).format(d).slice(0, 10);

export type Periode = { type: TypeRapport; debut: string; fin: string };
export function periodeDe(type: TypeRapport, j: string): Periode {
  if (type === 'jour') return { type, debut: j, fin: j };
  if (type === 'semaine') { const debut = plus(j, -((jourSemaine(j) + 6) % 7)); return { type, debut, fin: plus(debut, 6) }; }
  const debut = j.slice(0, 8) + '01', suivant = plus(debut, 32).slice(0, 8) + '01';
  return { type, debut, fin: plus(suivant, -1) };
}
export const decaler = (p: Periode, sens: 1 | -1) => periodeDe(p.type, sens === 1 ? plus(p.fin, 1) : plus(p.debut, -1));

const majuscule = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const NOM = (j: string) => majuscule(MOIS[D(j).getUTCMonth()]);
/** « LE 14 JANVIER 2027 », « DU 11 AU 15 JANVIER 2027 » ou « DU 28 DECEMBRE 2026 AU 01 JANVIER 2027 », comme dans le modèle. */
export function libellePeriode(debut: string, fin: string) {
  const [a, m] = [debut.slice(0, 4), debut.slice(5, 7)], j = (x: string) => x.slice(8);
  if (debut === fin) return `LE ${j(debut)} ${NOM(debut)} ${a}`;
  if (a !== fin.slice(0, 4)) return `DU ${j(debut)} ${NOM(debut)} ${a} AU ${j(fin)} ${NOM(fin)} ${fin.slice(0, 4)}`;
  if (m !== fin.slice(5, 7)) return `DU ${j(debut)} ${NOM(debut)} AU ${j(fin)} ${NOM(fin)} ${a}`;
  return `DU ${j(debut)} AU ${j(fin)} ${NOM(debut)} ${a}`;
}

// --- Organigramme : même logique que Gestion Courrier (unités imbriquées, un responsable par unité, protection contre les boucles).
export type Entite = { id: string; nom: string; type: string; parentId: string | null; responsableId: string | null; ordre: number; actif: boolean; description?: string | null };
export type Personne = { id: string; nom: string; entiteId: string | null; actif: boolean; role: string; email?: string };
/** De la racine jusqu'à l'unité. */
export function chemin(entites: Entite[], id: string | null): Entite[] {
  const par = new Map(entites.map(e => [e.id, e])), l: Entite[] = [], vus = new Set<string>();
  for (let e = id ? par.get(id) : undefined; e && !vus.has(e.id); e = e.parentId ? par.get(e.parentId) : undefined) { vus.add(e.id); l.unshift(e); }
  return l;
}
/** L'unité et tout ce qui en dépend. */
export function descendants(entites: Entite[], id: string): Set<string> {
  const ids = new Set([id]); let avant = 0;
  while (ids.size > avant) { avant = ids.size; for (const e of entites) if (e.parentId && ids.has(e.parentId)) ids.add(e.id); }
  return ids;
}
/** Les personnes dont cet utilisateur est le responsable, directement ou par une unité supérieure. */
export function perimetre(entites: Entite[], personnes: Personne[], moi: string): Set<string> {
  const unites = new Set<string>();
  for (const e of entites) if (e.actif && e.responsableId === moi) for (const i of descendants(entites, e.id)) unites.add(i);
  return new Set(personnes.filter(p => p.id !== moi && p.entiteId && unites.has(p.entiteId)).map(p => p.id));
}
export type Etape = { id: string; nom: string; unite: string; decision?: 'valide'; par?: string; le?: string };
/** Remonte l'organigramme et retient les premiers responsables actifs, autres que l'auteur, dans la limite du nombre de niveaux réglé. */
export function circuitDe(entites: Entite[], personnes: Personne[], auteur: Personne, niveaux: number): Etape[] {
  const l: Etape[] = [];
  for (const e of chemin(entites, auteur.entiteId).reverse()) {
    if (l.length >= niveaux) break;
    const r = e.actif && e.responsableId ? personnes.find(p => p.id === e.responsableId && p.actif) : undefined;
    if (r && r.id !== auteur.id && !l.some(x => x.id === r.id)) l.push({ id: r.id, nom: r.nom, unite: e.nom });
  }
  return l;
}

// --- Compilation. Une tâche notée plusieurs jours de suite donne une seule ligne, avec son temps total et son dernier statut.
export type Avancement = { tacheId: string; activiteId: string; activite: string; intitule: string; permanente: boolean; echeance: string | null; jour: string; statut: Statut; resultat: string; observation: string; minutes: number };
export type LigneTache = { tacheId: string; agent?: string; tache: string; resultat: string; observation: string; statut: string; duree: string };
/** « section » : nom de la sous-unité, dans un rapport qui en réunit plusieurs. */
export type Ligne = { section?: string; activite: string; taches: LigneTache[] };
export const duree = (m: number) => !m ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`;

const SUITE: Record<TypeRapport, string> = { jour: '', semaine: 'Reporté à la semaine suivante', mois: 'Reporté au mois suivant' };
export function compiler(entrees: Avancement[], type: TypeRapport, r: Reglages): Ligne[] {
  const activites = new Map<string, { activite: string; taches: Map<string, Avancement[]> }>();
  for (const a of [...entrees].sort((x, y) => x.jour.localeCompare(y.jour))) {
    const g = activites.get(a.activiteId) ?? { activite: a.activite, taches: new Map() };
    g.taches.set(a.tacheId, [...(g.taches.get(a.tacheId) ?? []), a]); activites.set(a.activiteId, g);
  }
  return [...activites.values()].map(g => ({
    activite: g.activite,
    taches: [...g.taches.values()].map(l => {
      const der = l[l.length - 1], res = [...l].reverse().find(a => a.resultat)?.resultat ?? '';
      const mot = der.permanente && der.statut !== 'bloquee' ? 'Activité permanente' : r.statuts[der.statut];
      const obs = der.observation ? (der.statut === 'bloquee' || der.statut === 'annulee' ? `${mot} : ${der.observation}` : der.observation) : mot;
      const ouverte = !der.permanente && (der.statut === 'en_cours' || der.statut === 'bloquee');
      return {
        tacheId: der.tacheId, tache: der.permanente && l.length > 1 ? `${der.intitule} (${l.length} jours)` : der.intitule, resultat: res,
        observation: ouverte && r.rapport.reports && SUITE[type] ? `${obs.replace(/[.\s]+$/, '')}. ${SUITE[type]}` : obs,
        statut: r.statuts[der.statut], duree: duree(l.reduce((s, a) => s + a.minutes, 0)),
      };
    }),
  }));
}

/** Rapport d'une unité : les rapports de ses membres, réunis. Une même tâche faite à plusieurs donne une seule ligne avec tous les noms. */
export function reunir(membres: { nom: string; unite: string; entrees: Avancement[] }[], type: TypeRapport, r: Reglages): Ligne[] {
  const sections = new Map<string, Map<string, { activite: string; taches: Map<string, LigneTache[]> }>>(), cle = (x: string) => x.trim().toLowerCase(), uniques = (l: string[]) => [...new Set(l.filter(Boolean))].join(' ; ');
  for (const m of membres) for (const g of compiler(m.entrees, type, r)) {
    const s = sections.get(m.unite) ?? new Map(), a = s.get(cle(g.activite)) ?? { activite: g.activite, taches: new Map() };
    for (const t of g.taches) { const k = cle(t.tache.replace(/ \(\d+ jours\)$/, '')); a.taches.set(k, [...(a.taches.get(k) ?? []), { ...t, agent: m.nom }]); }
    s.set(cle(g.activite), a); sections.set(m.unite, s);
  }
  return [...sections].flatMap(([section, s]) => [...s.values()].map(a => ({
    ...(sections.size > 1 ? { section } : {}), activite: a.activite,
    taches: [...a.taches.values()].map(l => ({ ...l[0], agent: l.map(t => t.agent).join(', '), resultat: uniques(l.map(t => t.resultat)), observation: uniques(l.map(t => t.observation)), statut: uniques(l.map(t => t.statut)) })),
  })));
}
/** « la Division de l'Informatique », « le Bureau Courrier » : pour le titre du rapport d'une unité. */
export const avecArticle = (nom: string) => /^(direction|division|cellule|section|coordination)\b/i.test(nom) ? `la ${nom}` : /^(service|bureau|secr[ée]tariat|sous-service|comit[ée]|conseil|cabinet)\b/i.test(nom) ? `le ${nom}` : nom;

export type Indicateurs = { taches: number; terminees: number; taux: number | null; bloquees: number; retards: number; minutes: number; parActivite: { activite: string; minutes: number }[]; joursSaisis: number; joursAttendus: number; manquants: string[] };
export function indicateurs(entrees: Avancement[], p: Periode, attendus: string[], aujourdhui: string): Indicateurs {
  const der = new Map<string, Avancement>(), temps = new Map<string, number>();
  for (const a of [...entrees].sort((x, y) => x.jour.localeCompare(y.jour))) { der.set(a.tacheId, a); temps.set(a.activite, (temps.get(a.activite) ?? 0) + a.minutes); }
  const l = [...der.values()].filter(a => a.statut !== 'annulee'), finies = l.filter(a => a.statut === 'terminee').length, saisis = new Set(entrees.map(a => a.jour));
  const limite = p.fin < aujourdhui ? p.fin : aujourdhui, manquants = attendus.filter(j => j <= limite && !saisis.has(j));
  return {
    taches: l.length, terminees: finies, taux: l.length ? Math.round(finies / l.length * 100) : null, bloquees: l.filter(a => a.statut === 'bloquee').length,
    retards: l.filter(a => a.statut !== 'terminee' && a.echeance && a.echeance < limite).length,
    minutes: entrees.reduce((s, a) => s + a.minutes, 0), parActivite: [...temps].map(([activite, minutes]) => ({ activite, minutes })).filter(x => x.minutes).sort((a, b) => b.minutes - a.minutes),
    joursSaisis: saisis.size, joursAttendus: attendus.filter(j => j <= limite).length, manquants,
  };
}

export type Document = { entete: string[]; titre: string; nom: string; signataire?: string; periode: string; signature: string; lignes: Ligne[]; colonnes: Colonne[]; couleurEntete: string; couleurNom: string };
export type EtatRapport = 'brouillon' | 'soumis' | 'valide' | 'renvoye' | 'rouvert';
