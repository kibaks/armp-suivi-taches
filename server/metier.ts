// Lecture des données et fabrication des rapports. Aucune route ici : ces fonctions sont utilisées par app.ts et testées seules.
import type { Base, Rangee } from './base.ts';
import { type Avancement, type Document, type Entite, type Indicateurs, type Periode, type Personne, type Reglages, REGLAGES_DEPART, avecArticle, chemin, compiler, descendants, indicateurs, jourSemaine, jours, libellePeriode, longue, reunir } from '../shared/regles.ts';

export class Erreur extends Error { constructor(public code: number, message: string, public champs?: Record<string, string>) { super(message); } }

export async function lireReglages(b: Base): Promise<Reglages> {
  const v = (await b.q("select valeur from parametres where cle='reglages'"))[0]?.valeur ?? {}, d = REGLAGES_DEPART;
  // Un réglage ajouté dans une version future prend sa valeur de départ tant qu'il n'a pas été enregistré.
  return { organisation: { ...d.organisation, ...v.organisation }, rapport: { ...d.rapport, ...v.rapport }, saisie: { ...d.saisie, ...v.saisie }, circuit: { ...d.circuit, ...v.circuit }, calendrier: { ...d.calendrier, ...v.calendrier }, statuts: { ...d.statuts, ...v.statuts }, modules: { ...d.modules, ...v.modules } };
}
export const lireEntites = async (b: Base): Promise<Entite[]> => (await b.q('select e.* from entites e join types_entites t on t.code=e.type order by t.ordre,e.ordre,e.nom')).map(e => ({ id: e.id, nom: e.nom, type: e.type, description: e.description, parentId: e.parent_id, responsableId: e.responsable_id, ordre: e.ordre, actif: e.actif }));
export const lirePersonnes = async (b: Base): Promise<(Personne & { email: string; fonction: string })[]> => (await b.q('select id,nom,email,role,entite_id,fonction,actif from utilisateurs order by nom')).map(u => ({ id: u.id, nom: u.nom, email: u.email, role: u.role, entiteId: u.entite_id, fonction: u.fonction, actif: u.actif }));

const versAvancement = (a: Rangee): Avancement => ({ tacheId: a.tache_id, activiteId: a.activite_id, activite: a.activite, intitule: a.intitule, permanente: a.permanente, echeance: a.echeance, jour: a.jour, statut: a.statut, resultat: a.resultat, observation: a.observation, minutes: a.minutes });
/** Les avancements de plusieurs personnes en une seule lecture, rangés par personne. */
export async function lireAvancementsDe(b: Base, qui: string[], debut: string, fin: string): Promise<Map<string, Avancement[]>> {
  const m = new Map<string, Avancement[]>(qui.map(i => [i, []]));
  for (const a of await b.q('select t.utilisateur_id,a.tache_id,t.activite_id,c.nom activite,t.intitule,t.permanente,t.echeance::text echeance,a.jour::text jour,a.statut,a.resultat,a.observation,a.minutes from avancements a join taches t on t.id=a.tache_id join activites c on c.id=t.activite_id where t.utilisateur_id=any($1) and a.jour between $2 and $3 order by a.jour,t.cree_le,t.id', [qui, debut, fin])) m.get(a.utilisateur_id)!.push(versAvancement(a));
  return m;
}
export const lireAvancements = async (b: Base, qui: string, debut: string, fin: string) => (await lireAvancementsDe(b, [qui], debut, fin)).get(qui)!;

/** Les jours où l'on attend une saisie : jours ouvrés, sans les fériés, les absences ni les jours d'avant l'arrivée de la personne. */
export async function joursAttendusDe(b: Base, qui: string[], debut: string, fin: string, r: Reglages): Promise<Map<string, string[]>> {
  const feries = new Set((await b.q('select jour::text j from feries where jour between $1 and $2', [debut, fin])).map(f => f.j)), ouvres = jours(debut, fin).filter(j => r.calendrier.joursOuvres.includes(jourSemaine(j)) && !feries.has(j));
  const abs = await b.q('select utilisateur_id u,debut::text d,fin::text f from absences where utilisateur_id=any($1) and debut<=$3 and fin>=$2', [qui, debut, fin]);
  const arrivees = await b.q("select u.id,(u.cree_le at time zone 'Africa/Kinshasa')::date::text j,(select min(creee_jour)::text from taches t where t.utilisateur_id=u.id) p from utilisateurs u where u.id=any($1)", [qui]);
  return new Map(arrivees.map(a => { const depuis = a.p && a.p < a.j ? a.p : a.j, siennes = abs.filter(x => x.u === a.id); return [a.id, ouvres.filter(j => j >= depuis && !siennes.some(x => x.d <= j && j <= x.f))]; }));
}
export const joursAttendus = async (b: Base, qui: string, debut: string, fin: string, r: Reglages) => (await joursAttendusDe(b, [qui], debut, fin, r)).get(qui) ?? [];

const capitales = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** La semaine du titre s'arrête au dernier jour ouvré, sauf si l'on a travaillé le week-end. */
const finTitre = (p: Periode, r: Reglages, dernier: string) => { const ouvres = jours(p.debut, p.fin).filter(j => r.calendrier.joursOuvres.includes(jourSemaine(j))); return p.type === 'semaine' ? [ouvres.at(-1) ?? p.fin, dernier].sort()[1] : p.fin; };
const habillage = (r: Reglages, p: Periode, date: string) => ({ titre: r.rapport.titre, signature: r.rapport.signature.replaceAll('{ville}', r.organisation.ville).replaceAll('{date}', longue(p.type === 'jour' ? p.debut : date)), couleurEntete: r.rapport.couleurEntete, couleurNom: r.rapport.couleurNom });
const enTete = (entites: Entite[], id: string | null, r: Reglages) => chemin(entites, id).filter(e => r.rapport.entete.includes(e.type)).map(e => capitales(e.nom));

export async function fabriquer(b: Base, agent: Personne, p: Periode, r: Reglages, aujourdhui: string, date = aujourdhui): Promise<{ document: Document; indicateurs: Indicateurs }> {
  const entrees = await lireAvancements(b, agent.id, p.debut, p.fin);
  return {
    document: { ...habillage(r, p, date), entete: enTete(await lireEntites(b), agent.entiteId, r), nom: agent.nom, periode: libellePeriode(p.debut, finTitre(p, r, entrees.at(-1)?.jour ?? p.debut)), lignes: compiler(entrees, p.type, r), colonnes: r.rapport.colonnes.filter(c => c.visible && c.cle !== 'agent') },
    indicateurs: indicateurs(entrees, p, await joursAttendus(b, agent.id, p.debut, p.fin, r), aujourdhui),
  };
}
/** Le rapport d'une unité réunit les saisies de toutes les personnes de l'unité et de ses sous-unités. */
export async function fabriquerUnite(b: Base, unite: Entite, signataire: string, p: Periode, r: Reglages, aujourdhui: string, date = aujourdhui): Promise<{ document: Document }> {
  const entites = await lireEntites(b), rang = new Map(entites.map((e, i) => [e.id, i])), ids = descendants(entites, unite.id), gens = (await lirePersonnes(b)).filter(x => x.entiteId && ids.has(x.entiteId)).sort((x, y) => (x.entiteId === unite.id ? -1 : rang.get(x.entiteId!)!) - (y.entiteId === unite.id ? -1 : rang.get(y.entiteId!)!) || x.nom.localeCompare(y.nom, 'fr'));
  const l = await lireAvancementsDe(b, gens.map(x => x.id), p.debut, p.fin), dernier = [...l.values()].flat().reduce((m, a) => a.jour > m ? a.jour : m, p.debut);
  return { document: { ...habillage(r, p, date), entete: enTete(entites, unite.id, r), nom: avecArticle(unite.nom), signataire, periode: libellePeriode(p.debut, finTitre(p, r, dernier)), lignes: reunir(gens.map(x => ({ nom: x.nom, unite: entites[rang.get(x.entiteId!)!].nom, entrees: l.get(x.id)! })), p.type, r), colonnes: r.rapport.colonnes.filter(c => c.visible) } };
}

/** Le dernier rapport envoyé ou validé qui empêche de modifier ce jour, s'il existe. */
export async function verrou(b: Base, qui: string, jour: string): Promise<Rangee | undefined> {
  return (await b.q(`select r.type,r.etat,r.debut::text debut from rapports r where r.utilisateur_id=$1 and r.entite_id is null and $2::date between r.debut and r.fin and r.etat in ('soumis','valide')
    and r.version=(select max(version) from rapports x where x.utilisateur_id=r.utilisateur_id and x.entite_id is null and x.type=r.type and x.debut=r.debut) order by r.type desc limit 1`, [qui, jour]))[0];
}
/** Vérifie qu'un jour peut encore être modifié par son auteur. Rend la raison du refus, ou null. */
export async function refusSaisie(b: Base, qui: string, jour: string, aujourdhui: string, r: Reglages, ecart: (a: string, b: string) => number): Promise<string | null> {
  if (jour > aujourdhui) return 'Ce jour n’est pas encore arrivé.';
  const v = await verrou(b, qui, jour);
  if (v) return `Le rapport ${v.type === 'mois' ? 'mensuel' : v.type === 'semaine' ? 'hebdomadaire' : 'journalier'} qui couvre ce jour est ${v.etat === 'valide' ? 'validé' : 'envoyé'}. Il faut qu’il soit renvoyé ou rouvert pour corriger.`;
  if (ecart(jour, aujourdhui) <= r.saisie.joursRattrapage) return null;
  const rouvert = (await b.q(`select 1 from rapports r where r.utilisateur_id=$1 and r.entite_id is null and $2::date between r.debut and r.fin and r.etat in ('renvoye','rouvert') and r.version=(select max(version) from rapports x where x.utilisateur_id=r.utilisateur_id and x.entite_id is null and x.type=r.type and x.debut=r.debut) limit 1`, [qui, jour])).length;
  return rouvert ? null : `Une journée se complète pendant ${r.saisie.joursRattrapage} jours. Au-delà, demandez à votre responsable de renvoyer le rapport concerné.`;
}
