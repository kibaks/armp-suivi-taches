# Suivi des tâches et rapports

Chacun note ses tâches du jour. L'application produit les rapports journalier, hebdomadaire et mensuel au format « tableau synoptique » de la division, en Word et en PDF, et les fait valider en suivant l'organigramme.

## Essayer

Il faut Node.js 22 ou plus.

```bash
npm install && npm run build && npm run demo
```

Ouvrir http://localhost:3000. Les données sont fictives. Comptes : `admin@essai.cd`, `dg@essai.cd`, `directeur@essai.cd`, `chef@essai.cd`, `agent@essai.cd`. Mot de passe : `essai-suivi-2027`.

## Qui fait quoi

- L'agent note ses tâches et envoie son rapport. Il ne voit que son propre travail.
- Le responsable d'une unité gère son périmètre : personnes, sous-unités, activités, validation, reporting et rapport de l'unité.
- Le rapport d'une unité réunit celui de ses membres et de ses sous-unités, puis remonte au niveau supérieur, jusqu'à la direction générale.

## Charte

Couleurs, polices et logos suivent la charte de l'ARMP : bleu `#1D4D93`, rouge `#E1000D`, orangé `#F4A72C`, or `#B37E10` et `#EAC653`, Poppins et Cinzel. Le rapport imprimé garde la présentation du modèle Word de la division.

## Contrôler

`npm run lint`, puis `npm test`. Avec `URL_TEST=postgres://…` (base vide), les tests de parcours tournent sur un vrai PostgreSQL.

## Organisation du code

- `shared/regles.ts` : droits, réglages de départ, périodes, organigramme, compilation. C'est le cœur.
- `server/` : API Express, base PostgreSQL, fichiers Word et PDF.
- `src/` : écrans React.

## Régler sans toucher au code

Dans Administration > Réglages : titre, colonnes, couleurs et en-tête du rapport, nombre de niveaux de validation, délai pour un oubli, jours ouvrés et fériés, nom des statuts, et fonctions facultatives (planning, temps passé, échéance).

## Mettre en ligne sur Vercel et Neon

1. Importer le dépôt dans Vercel. `vercel.json` règle la construction.
2. Ajouter `DATABASE_URL` (Neon, avec « connection pooling ») et `CODE_INSTALLATION` (un code long, choisi par vous). Ne jamais écrire leurs valeurs dans le code.
3. Ouvrir le site : la première page crée le compte administrateur, demande ce code et propose de créer les directions et divisions.
4. Ajouter les utilisateurs, puis désigner le responsable de chaque unité dans l'organigramme.

## Pas encore fait

Envoi de rappels par e-mail, saisie sans réseau (seul le texte en cours est gardé sur l'appareil), écran de gestion des rôles.
