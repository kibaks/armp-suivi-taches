// Structure de départ proposée à l'installation : directions et divisions de l'ARMP, reprises de Gestion Courrier, avec la Division de l'Informatique du modèle de rapport.
// Aucune personne n'est créée. Tout se modifie ensuite dans l'organigramme.
export const STRUCTURE: [cle: string, nom: string, type: string, parent: string | null][] = [
  ['dg', 'Direction Générale', 'direction_generale', null],
  ['sr', 'Services Rattachés à la Direction Générale', 'direction', 'dg'],
  ['reg', 'Direction de la Régulation', 'direction', 'dg'],
  ['dsc', 'Direction des Statistiques et de la Communication', 'direction', 'dg'],
  ['daf', 'Direction Administrative et Financière', 'direction', 'dg'],
  ['dfat', 'Direction de la Formation et des Appuis Techniques', 'direction', 'dg'],
  ['ppp', 'Direction de Partenariat Public-Privé', 'direction', 'dg'],
  ['prov', 'Division Administration des Provinces', 'division', 'sr'],
  ['audint', 'Division Audit interne', 'division', 'sr'],
  ['cgpmp', 'Secrétariat Permanent CGPMP', 'division', 'sr'],
  ['audit', 'Division Audits et Enquêtes', 'division', 'reg'],
  ['info', 'Division de l’Informatique', 'division', 'dsc'],
  ['sg', 'Division des Services Généraux', 'division', 'daf'],
  ['rh', 'Division des Ressources Humaines', 'division', 'daf'],
  ['compta', 'Division Finance et Comptabilité', 'division', 'daf'],
  ['fact', 'Division Facturation et Recouvrement', 'division', 'daf'],
  ['form', 'Division de la Formation', 'division', 'dfat'],
  ['appuis', 'Division des Appuis Techniques', 'division', 'dfat'],
];
