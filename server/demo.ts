// Données fictives pour l'essai local. Les noms de personnes sont inventés ; la structure reprend celle de Gestion Courrier, réduite à quelques unités.
import { type Base } from './base.ts';
import { hacher } from './app.ts';
import { type Statut, aujourdhuiA, periodeDe, plus } from '../shared/regles.ts';

export const MOT_DE_PASSE_ESSAI = 'essai-suivi-2027';
export async function charger(base: Base, aujourdhui = aujourdhuiA(new Date())): Promise<boolean> {
  if ((await base.q('select 1 from utilisateurs limit 1')).length) return false;
  await base.tx(async b => {
    const mdp = hacher(MOT_DE_PASSE_ESSAI), unite = async (nom: string, type: string, parent: string | null, ordre = 0) => (await b.q('insert into entites(nom,type,parent_id,ordre) values($1,$2,$3,$4) returning id', [nom, type, parent, ordre]))[0].id as string;
    const act0: Record<string, string> = {}, dg = await unite('Direction Générale', 'direction_generale', null), dsc = await unite('Direction des Statistiques et de la Communication', 'direction', dg, 1), daf = await unite('Direction Administrative et Financière', 'direction', dg, 2), info = await unite('Division de l’Informatique', 'division', dsc, 1); const com = await unite('Division de la Communication', 'division', dsc, 2); await unite('Division des Ressources Humaines', 'division', daf, 1);
    const personne = async (nom: string, email: string, role: string, entite: string | null, fonction = '') => (await b.q("insert into utilisateurs(nom,email,mot_de_passe,role,entite_id,fonction,cree_le) values($1,$2,$3,$4,$5,$6,now()-interval '60 days') returning id", [nom, email, mdp, role, entite, fonction]))[0].id as string;
    const dgp = await personne('Exemple Directeur Général', 'dg@essai.cd', 'DIRECTEUR_GENERAL', dg, 'Directeur général'); await b.q('update entites set responsable_id=$2 where id=$1', [dg, dgp]); await personne('Administrateur Essai', 'admin@essai.cd', 'SUPER_ADMIN', null); const dir = await personne('Exemple Directeur', 'directeur@essai.cd', 'DIRECTEUR', dsc, 'Directeur'), chef = await personne('Exemple Chef', 'chef@essai.cd', 'CHEF_DIVISION', info, 'Chef de division'), a1 = await personne('Exemple Agent', 'agent@essai.cd', 'AGENT', info, 'Technicien réseau'), a2 = await personne('Exemple Collègue', 'collegue@essai.cd', 'AGENT', info, 'Développeur'), c2 = await personne('Exemple Rédactrice', 'redaction@essai.cd', 'CHEF_DIVISION', com, 'Chef de division');
    await b.q('update entites set responsable_id=$2 where id=$1', [com, c2]); act0['Publication sur le site'] = (await b.q('insert into activites(nom,entite_id) values($1,$2) returning id', ['Publication sur le site', com]))[0].id;
    await b.q('update entites set responsable_id=$2 where id=$1', [dsc, dir]); await b.q('update entites set responsable_id=$2 where id=$1', [info, chef]);
    const act = act0; for (const n of ['Assistance aux utilisateurs', 'Équipement de l’accueil', 'Gestion du matériel', 'Sécurité des postes', 'Développement d’applications', 'Réseau et serveurs']) act[n] = (await b.q('insert into activites(nom,entite_id) values($1,$2) returning id', [n, info]))[0].id;
    const tache = async (qui: string, activite: string, intitule: string, l: [string, Statut, number, string?, string?][], permanente = false, echeance: string | null = null) => { l = l.filter(x => x[0] <= aujourdhui && x[0] >= plus(aujourdhui, -59)); if (!l.length) return; const id = (await b.q('insert into taches(utilisateur_id,activite_id,intitule,permanente,echeance,creee_jour) values($1,$2,$3,$4,$5,$6) returning id', [qui, act[activite], intitule, permanente, echeance, l[0][0]]))[0].id; for (const [j, s, , r = '', o = ''] of l) { await b.q('insert into avancements(tache_id,jour,statut,minutes,resultat,observation) values($1,$2,$3,$4,$5,$6)', [id, j, s, 0, r, o]); if (j < aujourdhui) await b.q('insert into jours_clos(utilisateur_id,jour) values($1,$2) on conflict do nothing', [qui, j]); } };
    const lundi = periodeDe('semaine', aujourdhui).debut, avant = plus(lundi, -7), d = (n: number) => plus(avant, n), j = (n: number) => plus(lundi, n);
    // Une tâche permanente ou inachevée reste la même tâche d'une semaine à l'autre.
    await tache(a1, 'Assistance aux utilisateurs', 'Réponse aux demandes d’aide', [d(0), d(1), d(2), d(3), d(4), j(0), j(1), j(2), j(3), j(4)].map(x => [x, 'terminee' as Statut, x === j(2) ? 180 : 120, 'Demandes du jour traitées']), true);
    await tache(a1, 'Réseau et serveurs', 'Remplacement du câblage du 2e étage', [[d(0), 'en_cours', 240], [d(1), 'en_cours', 240, 'Moitié de l’étage câblée'], [d(2), 'terminee', 180, 'Étage câblé et testé']]);
    await tache(a1, 'Équipement de l’accueil', 'Installation des postes de l’accueil', [[j(0), 'en_cours', 180, 'Deux postes installés'], [j(1), 'terminee', 240, 'Postes installés et en service']]);
    await tache(a1, 'Gestion du matériel', 'Préparation de l’inventaire', [[j(2), 'en_cours', 240, 'Inventaire commencé'], [j(3), 'bloquee', 120, '', 'liste du magasin non reçue']], false, j(3));
    await tache(a1, 'Sécurité des postes', 'Mise à jour des antivirus', [[j(3), 'en_cours', 180, 'Première partie des postes à jour'], [j(4), 'terminee', 240, 'Antivirus à jour']]);
    await tache(a2, 'Développement d’applications', 'Écran de saisie des tâches', [[d(0), 'en_cours', 360, 'Maquette validée'], [d(1), 'en_cours', 360], [d(3), 'en_cours', 300], [j(0), 'en_cours', 360], [j(1), 'en_cours', 300], [j(3), 'terminee', 300, 'Écran livré']]);
    await tache(chef, 'Gestion du matériel', 'Préparation de l’inventaire', [[j(0), 'en_cours', 0, 'Méthode définie']]);
    await tache(c2, 'Publication sur le site', 'Mise en ligne des communiqués', [[d(1), 'terminee', 0, 'Quatre communiqués publiés'], [j(0), 'terminee', 0, 'Deux communiqués publiés']], true);
    await tache(a2, 'Réseau et serveurs', 'Sauvegarde du serveur', [[d(1), 'terminee', 60, 'Sauvegarde contrôlée']]);
  });
  return true;
}
