// Lecture des données et fabrication des rapports. Aucune route ici : ces fonctions sont utilisées par app.ts et testées seules.
import type { Base, Rangee } from './base.ts';
import { type Avancement, type Document, type Entite, type Indicateurs, type Periode, type Personne, type Reglages, REGLAGES_DEPART, chemin, compiler, indicateurs, jourSemaine, jours, libellePeriode, longue } from '../shared/regles.ts';

export class Erreur extends Error { constructor(public code: number, message: string, public champs?: Record<string, string>) { super(message); } }

export async function lireReglages(b: Base): Promise<Reglages> {
  const v = (await b.q("select valeur from parametres where cle='reglages'"))[0]?.valeur ?? {}, d = REGLAGES_DEPART;
  // Un réglage ajouté dans une version future prend sa valeur de départ tant qu'il n'a pas été enregistré.
  return { organisation: { ...d.organisation, ...v.organisation }, rapport: { ...d.rapport, ...v.rapport }, saisie: { ...d.saisie, ...v.saisie }, circuit: { ...d.circuit, ...v.circuit }, calendrier: { ...d.calendrier, ...v.calendrier }, statuts: { ...d.statuts, ...v.statuts }, modules: { ...d.modules, ...v.modules } };
}
export const lireEntites = async (b: Base): Promise<Entite[]> => (await b.q('select e.* from entites e join types_entites t on t.code=e.type order by t.ordre,e.ordre,e.nom')).map(e => ({ id: e.id, nom: e.nom, type: e.type, description: e.description, parentId: e.parent_id, responsableId: e.responsable_id, ordre: e.ordre, actif: e.actif }));
export const lirePersonnes = async (b: Base): Promise<(Personne & { email: string; fonction: string })[]> => (await b.q('select id,nom,email,role,entite_id,fonction,actif from utilisateurs order by nom')).map(u => ({ id: u.id, nom: u.nom, email: u.email, role: u.role, entiteId: u.entite_id, fonction: u.fonction, actif: u.actif }));

const versAvancement = (a: Rangee): Avancement => ({ tacheId: a.tache_id, activiteId: a.activite_id, activite: a.activite, intitule: a.intitule, permanente: a.permanente, echeance: a.echeance, jour: a.jour, statut: a.statut, resultat: a.resultat, observation: a.observation, minutes: a.minutes });
export const lireAvancements = async (b: Base, qui: string, debut: string, fin: string): Promise<Avancement[]> =>
  (await b.q('select a.tache_id,t.activite_id,c.nom activite,t.intitule,t.permanente,t.echeance::text echeance,a.jour::text jour,a.statut,a.resultat,a.observation,a.minutes from avancements a join taches t on t.id=a.tache_id join activites c on c.id=t.activite_id where t.utilisateur_id=$1 and a.jour between $2 and $3 order by a.jour,t.cree_le,t.id', [qui, debut, fin])).map(versAvancement);

/** Les jours où l'on attend une saisie : jours ouvrés, sans les fériés ni les absences. */
export async function joursAttendus(b: Base, qui: string, debut: string, fin: string, r: Reglages): Promise<string[]> {
  const feries = new Set((await b.q('select jour::text j from feries where jour between $1 and $2', [debut, fin])).map(f => f.j));
  const abs = await b.q('select debut::text d,fin::text f from absences where utilisateur_id=$1 and debut<=$3 and fin>=$2', [qui, debut, fin]);
  const arrivee = (await b.q("select (cree_le at time zone 'Africa/Kinshasa')::date::text j, (select min(creee_jour)::text from taches where utilisateur_id=$1) p from utilisateurs where id=$1", [qui]))[0], depuis = arrivee?.p && arrivee.p < arrivee.j ? arrivee.p : arrivee?.j ?? debut;
  return jours(debut, fin).filter(j => j >= depuis && r.calendrier.joursOuvres.includes(jourSemaine(j)) && !feries.has(j) && !abs.some(a => a.d <= j && j <= a.f));
}

const capitales = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
export async function fabriquer(b: Base, agent: Personne, p: Periode, r: Reglages, aujourdhui: string, date = aujourdhui): Promise<{ document: Document; indicateurs: Indicateurs }> {
  const entrees = await lireAvancements(b, agent.id, p.debut, p.fin), entites = await lireEntites(b);
  // La semaine du titre s'arrête au dernier jour ouvré, sauf si l'agent a travaillé le week-end.
  const ouvres = jours(p.debut, p.fin).filter(j => r.calendrier.joursOuvres.includes(jourSemaine(j))), dernier = entrees.at(-1)?.jour ?? p.debut;
  const fin = p.type === 'semaine' ? [ouvres.at(-1) ?? p.fin, dernier].sort()[1] : p.fin, periode = libellePeriode(p.debut, fin);
  return {
    document: {
      entete: chemin(entites, agent.entiteId).filter(e => r.rapport.entete.includes(e.type)).map(e => capitales(e.nom)),
      titre: r.rapport.titre, nom: agent.nom, periode, lignes: compiler(entrees, p.type, r), colonnes: r.rapport.colonnes.filter(c => c.visible),
      signature: r.rapport.signature.replaceAll('{ville}', r.organisation.ville).replaceAll('{date}', longue(p.type === 'jour' ? p.debut : date)),
      couleurEntete: r.rapport.couleurEntete, couleurNom: r.rapport.couleurNom,
    },
    indicateurs: indicateurs(entrees, p, await joursAttendus(b, agent.id, p.debut, p.fin, r), aujourdhui),
  };
}

/** Le dernier rapport envoyé ou validé qui empêche de modifier ce jour, s'il existe. */
export async function verrou(b: Base, qui: string, jour: string): Promise<Rangee | undefined> {
  return (await b.q(`select r.type,r.etat,r.debut::text debut from rapports r where r.utilisateur_id=$1 and $2::date between r.debut and r.fin and r.etat in ('soumis','valide')
    and r.version=(select max(version) from rapports x where x.utilisateur_id=r.utilisateur_id and x.type=r.type and x.debut=r.debut) order by r.type desc limit 1`, [qui, jour]))[0];
}
/** Vérifie qu'un jour peut encore être modifié par son auteur. Rend la raison du refus, ou null. */
export async function refusSaisie(b: Base, qui: string, jour: string, aujourdhui: string, r: Reglages, ecart: (a: string, b: string) => number): Promise<string | null> {
  if (jour > aujourdhui) return 'Ce jour n’est pas encore arrivé.';
  const v = await verrou(b, qui, jour);
  if (v) return `Le rapport ${v.type === 'mois' ? 'mensuel' : v.type === 'semaine' ? 'hebdomadaire' : 'journalier'} qui couvre ce jour est ${v.etat === 'valide' ? 'validé' : 'envoyé'}. Il faut qu’il soit renvoyé ou rouvert pour corriger.`;
  if (ecart(jour, aujourdhui) <= r.saisie.joursRattrapage) return null;
  const rouvert = (await b.q(`select 1 from rapports r where r.utilisateur_id=$1 and $2::date between r.debut and r.fin and r.etat in ('renvoye','rouvert') and r.version=(select max(version) from rapports x where x.utilisateur_id=r.utilisateur_id and x.type=r.type and x.debut=r.debut) limit 1`, [qui, jour])).length;
  return rouvert ? null : `Une journée se complète pendant ${r.saisie.joursRattrapage} jours. Au-delà, demandez à votre responsable de renvoyer le rapport concerné.`;
}
