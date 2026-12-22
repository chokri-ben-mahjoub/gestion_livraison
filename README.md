# Livraison — SaaS de gestion de livraison

- Architecture : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Mise en production : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)

## Démarrage local

Prérequis : Node.js 22 ou plus, Docker Desktop.

1. Copier `.env.example` vers `.env` et remplir les trois valeurs.
2. `docker compose up -d --wait`
3. `cd server`, puis `npm install`, `npm run migrate`, `npm run dev`
4. Dans un second terminal : `cd client`, puis `npm install`, `npm run dev`
5. Ouvrir http://localhost:5173

Sans `SMTP_URL`, aucun e-mail ne part : les liens de confirmation et de réinitialisation s'affichent dans le terminal de l'API.

## Tests

`cd server` puis `npm test`. La base `livraison_test` est recréée à chaque exécution.

## Super administrateur

Dans `server`, définir `SUPER_ADMIN_EMAIL` et `SUPER_ADMIN_PASSWORD` (12 caractères minimum) dans le terminal, puis lancer `npm run create-super-admin`.
