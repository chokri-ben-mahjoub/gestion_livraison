# Architecture — SaaS de gestion de livraison

## 1. Vue d'ensemble

```
React (Vite)  ──HTTPS/JSON──▶  API Express  ──SQL──▶  PostgreSQL (RLS)
```

| Couche | Choix |
|---|---|
| Interface | React + TypeScript, Vite, Tailwind CSS, React Router, TanStack Query |
| API | Node.js, Express, TypeScript, validation avec Zod |
| Accès aux données | `pg` avec SQL paramétré (sans ORM, pour maîtriser la RLS) |
| Authentification | Mot de passe haché (bcrypt), jeton d'accès JWT de 15 min, jeton de rafraîchissement en cookie `httpOnly` |
| Environnement local | Docker Compose pour PostgreSQL |

```
/
├── client/          React
│   └── src/{pages, components, api, auth}
├── server/          Express
│   └── src/{routes, middleware, services, db}
├── db/migrations/   SQL
└── docs/
```

## 2. Rôles et droits

| Action | Super admin | Admin entreprise | Livreur | Client |
|---|:-:|:-:|:-:|:-:|
| Entreprises, plans, abonnements | oui | lecture de la sienne | — | — |
| Livreurs | — | oui | son profil | — |
| Commandes | compteurs seulement | toutes celles de l'entreprise | les siennes (statut) | — |
| Suivi par numéro | — | — | — | oui, sans compte |

Le super administrateur ne voit pas le détail des commandes : il n'en a pas besoin pour gérer les abonnements.

## 3. Isolation des données

Une seule base et un seul schéma ; chaque ligne métier porte `company_id`. Trois protections :

1. **API** : l'entreprise vient du jeton signé, jamais d'un paramètre envoyé par le navigateur.
2. **RLS PostgreSQL** : l'API se connecte avec `app_user`, et chaque requête s'exécute dans une transaction qui positionne le contexte :
   ```sql
   SELECT set_config('app.company_id', $1, true),
          set_config('app.user_id',    $2, true),
          set_config('app.role',       $3, true);
   ```
   Un filtre oublié dans le code ne laisse ainsi pas fuiter les données d'une autre entreprise.
3. **Clés étrangères composites** : une commande ne peut pas être affectée au livreur d'une autre entreprise.

La RLS fait confiance au contexte fourni par l'API : elle protège contre les oublis, pas contre un serveur compromis ou une injection SQL (d'où le SQL toujours paramétré).

La connexion, l'inscription et le suivi public n'ont pas encore de contexte. Ils passent par des fonctions SQL dédiées (`auth_find_user`, `register_company`, `track_order`). La table `refresh_tokens` n'a pas de RLS et ne contient que des empreintes.

## 4. Base de données

Schéma complet : [`db/migrations/001_init.sql`](../db/migrations/001_init.sql).

```mermaid
erDiagram
  plans ||--o{ subscriptions : ""
  companies ||--o{ subscriptions : ""
  companies ||--o{ users : ""
  users ||--o| drivers : "profil"
  users ||--o{ refresh_tokens : ""
  companies ||--o{ orders : ""
  drivers |o--o{ orders : "livre"
  orders ||--o{ order_status_history : ""
```

Le client final n'a pas de compte : ses coordonnées sont enregistrées dans la commande.

## 5. Statuts de livraison

```mermaid
stateDiagram-v2
  [*] --> en_attente
  en_attente --> assignee
  en_attente --> annulee
  assignee --> en_attente
  assignee --> recuperee
  assignee --> annulee
  recuperee --> en_livraison
  recuperee --> retournee
  en_livraison --> livree
  en_livraison --> echec
  echec --> en_livraison
  echec --> retournee
```

Les transitions, l'historique et les limites des plans sont appliqués par la base.

## 6. API (préfixe `/api`)

| Domaine | Routes |
|---|---|
| Authentification | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` · `POST /auth/password/forgot`, `/reset`, `/change` · `POST /auth/verify`, `/verify/resend` |
| Commandes | `GET, POST /orders` · `GET, PATCH /orders/:id` · `POST /orders/:id/assign` · `POST /orders/:id/status` |
| Livreurs | `GET, POST /drivers` · `PATCH /drivers/:id` |
| Tableau de bord | `GET /dashboard` |
| Suivi public | `GET /track/:numero` (débit limité) |
| Super admin | `/admin/companies`, `/admin/plans`, `/admin/subscriptions` |

Filtres des commandes : statut, livreur, ville, période, recherche (numéro, nom, téléphone), avec pagination.

L'API refuse l'accès si l'entreprise est suspendue ou le compte désactivé. Sans abonnement en cours, la création de commandes et de livreurs est bloquée.

## 7. Étapes de développement

1. **Socle** : projets `client` et `server`, PostgreSQL, migration, tests d'isolation.
2. **Comptes** : inscription d'entreprise, connexion, rôles.
3. **Livreurs**.
4. **Commandes** : création, affectation, statuts, filtres.
5. **Espace livreur**, pensé pour le mobile.
6. **Suivi public** par numéro.
7. **Tableau de bord**.
8. **Super administrateur** : entreprises, plans, abonnements.
9. **Finitions** : responsive, tests, guide de déploiement.

## 8. Hypothèses à confirmer

- **Paiement** : pas de paiement en ligne ; le super administrateur active les abonnements à la main.
- **Devise** : EUR par défaut, réglable par entreprise. Les tarifs des plans (19 / 49 / 149) sont des exemples.
- **Essai** : 14 jours à l'inscription.
- **Langue** : français uniquement.
