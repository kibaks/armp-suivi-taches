# Suivi des tâches et rapports

Chacun note ses tâches du jour. L'application produit les rapports journalier, hebdomadaire et mensuel au format « tableau synoptique » de la division, en Word et en PDF, et les fait valider en suivant l'organigramme.

## Essayer

Il faut Node.js 22 ou plus.

```bash
npm install && npm run build && npm run demo
```

Ouvrir http://localhost:3000. Les données sont fictives. Comptes : `admin@essai.cd`, `directeur@essai.cd`, `chef@essai.cd`, `agent@essai.cd`. Mot de passe : `essai-suivi-2027`.

## Contrôler

`npm run lint`, puis `npm test`. Avec `URL_TEST=postgres://…` (base vide), les tests de parcours tournent sur un vrai PostgreSQL.

## Organisation du code

- `shared/regles.ts` : droits, réglages de départ, périodes, organigramme, compilation. C'est le cœur.
- `server/` : API Express, base PostgreSQL, fichiers Word et PDF.
- `src/` : écrans React.

## Régler sans toucher au code

Dans Administration > Réglages : titre, colonnes, couleurs et en-tête du rapport, nombre de niveaux de validation, délai pour un oubli, jours ouvrés et fériés, nom des statuts, et fonctions facultatives (planning, analyse, temps passé, échéance).

## Mettre en ligne sur Vercel et Neon

1. Importer le dépôt dans Vercel. `vercel.json` règle la construction.
2. Ajouter `DATABASE_URL` (Neon, avec « connection pooling ») et `CODE_INSTALLATION` (un code long, choisi par vous). Ne jamais écrire leurs valeurs dans le code.
3. Ouvrir le site : la première page crée le compte administrateur et demande ce code.
4. Créer les unités, puis les utilisateurs, puis désigner le responsable de chaque unité.

## Pas encore fait

Envoi de rappels par e-mail, saisie sans réseau (seul le texte en cours est gardé sur l'appareil), rapport réuni d'une division, écran de gestion des rôles.
