# CloudOps Manager

Plateforme web full-stack de gestion de projets, serveurs et applications cloud, avec supervision (CPU/RAM), alertes et dashboard.

**Stack** : Next.js 16 (App Router, TypeScript, Tailwind) · NestJS 11 (REST, Swagger) · PostgreSQL 16 + Prisma 6 · JWT + rôles · Docker Compose · Jest + Supertest · AWS + Terraform

## Équipe

| Membre | Modules |
|---|---|
| Étudiant A — Houssem Eddine | Socle backend, authentification, utilisateurs, projets, environnements, dashboard, Docker |
| Étudiant B — Houssem Ben Chabbeh | Serveurs, applications, monitoring, alertes, socle frontend |

Détail dans [docs/04-repartition-planning.md](docs/04-repartition-planning.md).

## Structure du dépôt

```
CloudOps_Manager/
├── backend/                # API NestJS
│   ├── prisma/             # schema.prisma, migrations, seed.ts (données de démo)
│   ├── src/
│   │   ├── common/         # décorateurs, guards, filtre d'exceptions, pagination
│   │   ├── prisma/         # PrismaService (module global)
│   │   ├── auth/           # register, login, me (JWT)
│   │   ├── users/          # profil + gestion des utilisateurs (Admin)
│   │   ├── projects/       # projets et membres
│   │   ├── environments/   # environnements d'un projet (dev, staging, prod)
│   │   ├── servers/        # CRUD serveurs
│   │   ├── applications/   # applications déployées sur les serveurs
│   │   ├── monitoring/     # mesures CPU/RAM, simulation planifiée, disponibilité
│   │   ├── alerts/         # règles d'alerte, incidents, vérification planifiée
│   │   ├── dashboard/      # compteurs et graphiques agrégés
│   │   └── health/         # GET /health
│   └── test/               # tests e2e (Supertest, vraie base)
├── frontend/               # Application Next.js
│   └── src/
│       ├── app/            # pages : (auth) connexion/inscription, (dashboard) pages protégées
│       ├── components/     # composants par module + ui/ (boutons, tableaux, modales) + charts/
│       ├── hooks/          # useApi (chargement, rafraîchissement périodique)
│       ├── lib/            # client API, session, permissions, formats
│       └── types/          # types des réponses de l'API
├── infra/                  # Déploiement AWS (Terraform)
│   ├── deploy.ps1          # une commande : crée toute l'architecture
│   ├── destroy.ps1         # supprime tout et vérifie qu'il ne reste rien
│   ├── registry/           # images Docker (ECR)
│   └── app/                # réseau, sécurité, base, load balancer, serveurs
├── docs/                   # Analyse, UML, architecture, planning, guides de démonstration
├── docker-compose.yml      # PostgreSQL + API + frontend (backend/Dockerfile, frontend/Dockerfile)
└── .env.example
```

## Documentation

- [01 — Analyse des besoins](docs/01-analyse-besoins.md)
- [02 — Modélisation UML](docs/02-uml.md)
- [03 — Architecture](docs/03-architecture.md)
- [04 — Répartition et planning](docs/04-repartition-planning.md)
- [05 — Workflow Git](docs/05-git-workflow.md)
- [Déploiement Docker sur une VM](docs/deployment.md)
- [Guide de démonstration : en local](docs/demo-guide.md)
- [Guide de démonstration : sur AWS](docs/demo-guide-aws.md)

## Installation

Prérequis : Node.js 20+, npm, Docker Desktop.

```bash
# 1. Variables d'environnement (à la racine pour Docker, dans backend/ pour l'API et Prisma)
cp .env.example .env
cp .env.example backend/.env
# Modifier POSTGRES_PASSWORD, DATABASE_URL et JWT_SECRET dans les deux fichiers

# 2. Base de données
docker compose up -d db

# 3. Backend
cd backend
npm install                 # lance aussi "prisma generate"
npx prisma migrate deploy   # applique les migrations
npm run db:seed             # optionnel : données de démonstration (voir plus bas)
npm run start:dev

# 4. Frontend (autre terminal)
cd frontend
npm install
npm run dev
```

| Service | URL |
|---|---|
| Frontend | http://localhost:3000 |
| API | http://localhost:3001/api/v1 |
| Swagger | http://localhost:3001/api/docs |
| Santé de l'API | http://localhost:3001/api/v1/health |

Le **premier compte inscrit** devient automatiquement **ADMIN** ; les suivants sont **VIEWER**.

## Données de démonstration (seed)

```bash
cd backend
npm run db:seed                                   # ou : npx prisma db seed
docker compose exec backend npx prisma db seed    # même chose dans le conteneur Docker
```

| Contenu | Détail |
|---|---|
| Comptes | `admin@cloudops.local` (ADMIN), `devops@cloudops.local` (DEVOPS), `viewer@cloudops.local` (VIEWER), `ancien@cloudops.local` (désactivé) |
| Mot de passe | `Password1!`, ou la valeur de `SEED_PASSWORD` |
| Projets | Boutique en ligne (dev, staging, prod), API Paiement (dev, prod), Intranet RH (archivé) |
| Serveurs | 10 serveurs AWS, Azure, GCP, OVH et on-premise : actifs, en maintenance, arrêtés, un hors ligne |
| Applications | 13, dont une en échec |
| Monitoring | 12 h de mesures CPU/RAM (une toutes les 2 min), avec quelques pics |
| Alertes | 5 règles (dont une désactivée) et 8 incidents : 2 ouverts, 1 pris en charge, 5 résolus |

Le seed ne s'exécute qu'une fois : si `admin@cloudops.local` existe déjà, il ne fait rien.
`SEED_RESET=true npm run db:seed` **vide toutes les tables** (y compris les comptes créés à la main) puis recrée les données.
Après le seed, la simulation (toutes les 30 s) et la vérification des alertes (toutes les 60 s) continuent à partir de ces données.

## Lancer avec Docker (tout en conteneurs)

```bash
cp .env.example .env            # modifier POSTGRES_PASSWORD et JWT_SECRET
docker compose up -d --build    # base + API + frontend
docker compose ps               # les 3 services doivent être "healthy" / "running"
docker compose logs -f backend  # logs de l'API (migrations appliquées au démarrage)
docker compose exec backend npx prisma db seed   # optionnel : données de démonstration
```

L'API applique les migrations Prisma (`prisma migrate deploy`) à chaque démarrage. Les données restent dans le volume `pgdata` après `docker compose down` (`docker compose down -v` les supprime).
`NEXT_PUBLIC_API_URL` est écrit dans le frontend **au build** : après l'avoir changé, relancer `docker compose up -d --build frontend`.
Déploiement sur une VM : [docs/deployment.md](docs/deployment.md).

## Déployer sur AWS

![Architecture AWS : le trafic passe par le load balancer vers deux serveurs, puis PostgreSQL ; un serveur en panne est remplacé](docs/images/aws-architecture.gif)

Trois niveaux dans un VPC : un **load balancer** public, deux serveurs **EC2** dans deux zones (Next.js + NestJS), une base **RDS PostgreSQL** privée. Si un serveur tombe, le site reste en ligne et le groupe Auto Scaling le remplace. Vue complète : [aws-architecture.png](docs/images/aws-architecture.png).

Prérequis : AWS CLI avec des identifiants valides (AWS Academy Learner Lab), Terraform 1.11+, Docker Desktop démarré, PowerShell.

```powershell
.\infra\deploy.ps1            # tout créer ; affiche l'adresse du site et le mot de passe des comptes de démo
.\infra\deploy.ps1 -Public    # même chose, site ouvert à tous (sinon : votre adresse IP seulement)
.\infra\destroy.ps1           # tout supprimer après la séance
```

- **Coût** : environ 0,11 $ par heure tant que l'architecture est en place. Toujours finir par `destroy.ps1`.
- **Secrets** : générés par Terraform et lus par les serveurs dans Parameter Store. L'état Terraform, qui les contient, est dans un bucket S3 privé et chiffré, jamais dans Git.
- **Limites** : HTTP seulement (le Learner Lab refuse CloudFront et il n'y a pas de nom de domaine), base sur une seule zone.

Déroulé complet, démonstration de panne et problèmes fréquents : [docs/demo-guide-aws.md](docs/demo-guide-aws.md).

## Scripts backend

| Commande | Rôle |
|---|---|
| `npm run start:dev` | API en mode watch |
| `npm run build` | Compilation |
| `npm run lint` | ESLint + Prettier |
| `npm test` | Tests unitaires (Jest) |
| `npm run test:e2e` | Tests e2e (base de données démarrée et migrée) |
| `npm run prisma:migrate` | Créer une nouvelle migration (développement) |
| `npm run prisma:studio` | Interface web pour consulter la base |
| `npm run db:seed` | Données de démonstration (`prisma/seed.ts`) |
| `npm run test:cov` | Tests unitaires avec couverture (`coverage/`) |

## Variables d'environnement

Modèle : [.env.example](.env.example). Copié à la racine (`.env`, lu par Docker Compose) et dans `backend/` (`backend/.env`, lu par l'API et Prisma).

| Variable | Rôle | Défaut |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Compte et base PostgreSQL créés par le conteneur `db` | `cloudops`, à changer, `cloudops` |
| `POSTGRES_PORT` | Port de PostgreSQL sur la machine | `5432` |
| `DATABASE_URL` | Connexion de l'API à la base (développement local). Docker Compose la construit lui-même avec l'hôte `db` | |
| `BACKEND_PORT` | Port de l'API | `3001` |
| `JWT_SECRET` | Clé de signature des jetons : longue chaîne aléatoire, obligatoire | |
| `JWT_EXPIRES_IN` | Durée de validité d'un jeton | `1h` |
| `CORS_ORIGIN` | Adresse du frontend vue par le navigateur | `http://localhost:3000` |
| `METRICS_INTERVAL_SECONDS` | Période de la simulation CPU/RAM (`0` = arrêtée) | `30` |
| `ALERTS_INTERVAL_SECONDS` | Période de vérification des règles d'alerte (`0` = arrêtée) | `60` |
| `FRONTEND_PORT` | Port du frontend | `3000` |
| `NEXT_PUBLIC_API_URL` | Adresse de l'API vue par le navigateur, écrite dans le frontend au build | `http://localhost:3001/api/v1` |
| `SEED_PASSWORD` | Mot de passe des comptes de démonstration | `Password1!` |
| `SEED_RESET` | `true` : vider toutes les tables avant le seed | |

Les tests e2e mettent eux-mêmes `METRICS_INTERVAL_SECONDS` et `ALERTS_INTERVAL_SECONDS` à `0`.

## API disponible

Toutes les routes sont préfixées par `/api/v1` et demandent un jeton `Authorization: Bearer <token>`, sauf celles marquées *public*.

| Module | Routes | Accès |
|---|---|---|
| Health | `GET /health` | public |
| Auth | `POST /auth/register`, `POST /auth/login` | public |
| Auth | `GET /auth/me` | connecté |
| Users | `PATCH /users/me`, `PATCH /users/me/password` | connecté |
| Users | `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/status`, `DELETE /users/:id` | Admin |
| Servers | `GET /servers` (pagination, recherche, filtres, tri), `GET /servers/:id` | connecté |
| Servers | `POST /servers`, `PATCH /servers/:id`, `PATCH /servers/:id/status` | Admin, DevOps |
| Servers | `DELETE /servers/:id` | Admin |
| Projects | `GET /projects` (pagination, recherche, filtres `status`, `memberId`), `GET /projects/:id` | connecté |
| Projects | `POST /projects`, `PATCH /projects/:id`, `POST /projects/:id/members`, `DELETE /projects/:id/members/:userId` | Admin, DevOps |
| Projects | `DELETE /projects/:id` | Admin |
| Environments | `GET /projects/:id/environments` | connecté |
| Environments | `POST /projects/:id/environments`, `PATCH /environments/:id` | Admin, DevOps |
| Environments | `DELETE /environments/:id` (409 s'il reste des serveurs) | Admin |
| Applications | `GET /applications` (pagination, recherche, filtres), `GET /applications/:id` | connecté |
| Applications | `POST /applications`, `PATCH /applications/:id` | Admin, DevOps |
| Applications | `DELETE /applications/:id` | Admin |
| Monitoring | `GET /monitoring/servers/:id/metrics` (période `from`/`to`, `limit`), `GET /monitoring/servers/:id/latest`, `GET /monitoring/servers/:id/uptime` | connecté |
| Monitoring | `POST /monitoring/servers/:id/metrics` (mesure manuelle) | Admin, DevOps |
| Alert rules | `GET /alert-rules` (filtres `serverId`, `global`, `metric`, `severity`, `isActive`), `GET /alert-rules/:id` | connecté |
| Alert rules | `POST /alert-rules`, `PATCH /alert-rules/:id`, `DELETE /alert-rules/:id` | Admin, DevOps |
| Alerts | `GET /alerts` (filtres `status`, `severity`, `serverId`, `ruleId`, `projectId`, `environmentId`, période, recherche), `GET /alerts/:id` | connecté |
| Alerts | `PATCH /alerts/:id/acknowledge`, `PATCH /alerts/:id/resolve`, `POST /alerts/evaluate` (vérification immédiate) | Admin, DevOps |
| Dashboard | `GET /dashboard/summary`, `GET /dashboard/charts` (filtres `projectId`, `environmentId`, période `from`/`to`) | connecté |

Format d'erreur commun : `{ statusCode, message, error, timestamp, path }`.

## Rôles

Admin · DevOps · Viewer — matrice des permissions dans [docs/01-analyse-besoins.md](docs/01-analyse-besoins.md).

## Avancement

- [x] Semaine 1 — Analyse, UML, architecture, repository, initialisation backend et frontend
- [x] Semaine 2 — Prisma, modèles de données et migrations (projets et monitoring)
- [x] Semaine 3 — JWT, guards, rôles, validation, Swagger, utilisateurs, CRUD serveurs
- [x] Semaine 3 — Projets / environnements, applications
- [x] Semaine 4 — Interface Next.js, authentification, pages serveurs
- [x] Semaine 5 — Pages projets et applications, monitoring (scheduler CPU/RAM)
- [x] Semaine 6 — Alertes, dashboard
- [x] Semaine 7 — Docker, seed, variables d'environnement, tests
- [x] Semaine 7 — Déploiement sur AWS (Terraform)
- [ ] Semaine 8 — Rapport et soutenance

## Workflow Git

Branches `feature/*`, `chore/*`, `fix/*` → Pull Request relue par l'autre membre → `develop` → `main`. Commits au format Conventional Commits. Voir [docs/05-git-workflow.md](docs/05-git-workflow.md).
