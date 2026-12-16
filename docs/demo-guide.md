# Guide de démonstration

Comment lancer CloudOps Manager avec des données de démonstration, puis le scénario à suivre pendant la soutenance.

Les commandes sont écrites pour **PowerShell** (Windows). Sous Git Bash, remplacer `;` par `&&`, `Copy-Item` par `cp` et `$env:X = "y"; commande` par `X=y commande`.

---

## 1. Prérequis

- Node.js 20+ et npm
- Docker Desktop **démarré** (l'icône de la baleine doit être verte)
- Le dépôt cloné, sur la branche `develop` à jour :

```powershell
cd CloudOps_Manager
git checkout develop
git pull
```

## 2. Variables d'environnement (une seule fois)

```powershell
Copy-Item .env.example .env
Copy-Item .env.example backend/.env
```

Dans **les deux** fichiers, modifier :
- `POSTGRES_PASSWORD` et le mot de passe dans `DATABASE_URL` (même valeur)
- `JWT_SECRET` : une longue chaîne aléatoire

Toutes les variables sont décrites dans le [README](../README.md#variables-denvironnement).

## 3. Lancer le projet

Deux possibilités : **A** pour développer (rechargement à chaud), **B** pour tout lancer en conteneurs comme sur la VM.

### A. En local (base dans Docker, API et frontend avec npm)

```powershell
docker compose up -d db          # cloudops-db doit être "healthy" (docker ps)

cd backend
npm install                      # dépendances + prisma generate
npx prisma migrate deploy        # crée / met à jour les tables
npm run db:seed                  # données de démonstration
npm run start:dev                # API : http://localhost:3001/api/v1

# autre terminal
cd frontend
npm install
npm run dev                      # http://localhost:3000
```

### B. Tout dans Docker

```powershell
docker compose up -d --build                      # base + API + frontend
docker compose ps                                 # api "healthy", web "running"
docker compose exec backend npx prisma db seed    # données de démonstration
```

Puis ouvrir http://localhost:3000.

### Les données de démonstration

| Compte | Rôle | Pour montrer |
|---|---|---|
| `admin@cloudops.local` | ADMIN | tout, y compris la gestion des utilisateurs et les suppressions |
| `devops@cloudops.local` | DEVOPS | création / modification, prise en charge des alertes |
| `viewer@cloudops.local` | VIEWER | lecture seule : les boutons d'action n'apparaissent pas |
| `ancien@cloudops.local` | VIEWER désactivé | connexion refusée (403) |

Mot de passe : `Password1!` (ou la valeur de `SEED_PASSWORD`).

Le seed crée 3 projets, 10 serveurs, 13 applications, 12 h de mesures CPU/RAM, 5 règles d'alerte et 8 incidents.
Il ne s'exécute qu'une fois : relancé, il affiche « Données de démonstration déjà présentes » et ne change rien.

Pour **repartir de zéro** juste avant la soutenance (les courbes se terminent alors à l'heure actuelle) :

```powershell
cd backend
$env:SEED_RESET = "true"; npm run db:seed; Remove-Item Env:SEED_RESET
```

Avec Docker : `docker compose exec -e SEED_RESET=true backend npx prisma db seed`.

> `SEED_RESET=true` **vide toutes les tables**, y compris les comptes créés à la main.

---

## 4. Scénario de démonstration (interface web)

Durée indicative : 10 à 12 minutes. Se connecter en **admin**.

### 4.1 Dashboard (`/`)

- Les 4 compteurs : projets, serveurs, applications, alertes ouvertes.
- Le graphique CPU/RAM moyen sur 24 h ; changer la période (6 h, 7 jours).
- Filtrer par **projet** « Boutique en ligne » puis par environnement **Production** : tous les chiffres et les graphiques suivent.
- Les répartitions : serveurs par état, alertes par gravité, serveurs par fournisseur.
- Les dernières alertes, avec un lien vers le serveur concerné.

### 4.2 Projets et environnements (`/projects`)

- « Intranet RH » est **archivé** (filtre par statut).
- Ouvrir « Boutique en ligne » : 3 environnements (Développement, Recette, Production) et 3 membres avec leur rôle dans le projet (OWNER / MEMBER).
- Ajouter un environnement, puis essayer de supprimer « Production » : refusé (**409**), il contient encore des serveurs.

### 4.3 Serveurs et applications (`/servers`, `/applications`)

- Recherche (`web`), filtres par fournisseur et par état, tri, pagination.
- `web-prod-02` est **hors ligne**, `worker-staging-01` en **maintenance**, `batch-pay-prod` **arrêté**.
- Créer un serveur : les erreurs de validation s'affichent champ par champ (IP invalide, 0 cœur...).
- Applications : `boutique-front` est en **échec** sur `web-prod-02`.

### 4.4 Monitoring (`/monitoring` et fiche d'un serveur)

- Ouvrir `db-prod-01` : courbes CPU/RAM, lignes pointillées des seuils d'alerte, disponibilité (uptime).
- Période 12 h : le pic CPU d'il y a 6 h et la montée de la dernière demi-heure.
- Bouton **Tableau** : les mêmes mesures sous forme de tableau.
- `web-prod-02` : marques rouges = mesures « down » depuis 1 h 15, la disponibilité baisse.
- Les mesures sont simulées toutes les 30 s : le graphique avance tout seul.

### 4.5 Alertes (`/alerts`)

- Onglet **Règles** : 2 règles globales (CPU > 90 % critique, RAM > 85 % avertissement), 2 règles propres à un serveur, 1 règle désactivée.
- Onglet **Incidents** : filtrer par statut et gravité.
  - `db-prod-01` : CPU > 75 %, **ouverte**.
  - `web-prod-02` : CPU > 90 %, **ouverte** juste avant la panne du serveur.
  - `api-pay-prod-01` : RAM > 85 %, **prise en charge** par Karim Haddad (devops).
- **Acquitter** l'alerte de `db-prod-01` : elle passe « prise en charge » avec le nom de la personne.
- **Résoudre** : si le seuil est toujours dépassé, la vérification suivante (60 s, ou bouton **Vérifier maintenant**) ouvre un nouvel incident.
- Créer une règle « CPU < 99 % » sur `web-dev-01`, cliquer **Vérifier maintenant** : un incident s'ouvre ; désactiver la règle : il est résolu automatiquement.

### 4.6 Rôles et sécurité

- Se déconnecter, se connecter en **viewer** : toutes les pages sont lisibles, mais aucun bouton Créer / Modifier / Supprimer / Acquitter ; le menu « Utilisateurs » n'apparaît pas.
- Se connecter avec `ancien@cloudops.local` : refusé, compte désactivé.
- En **admin**, page **Utilisateurs** : passer `viewer@cloudops.local` en DEVOPS. Le changement s'applique à la requête suivante, sans reconnexion.

---

## 5. Montrer l'API (Swagger)

Ouvrir **http://localhost:3001/api/docs**.

1. `POST /auth/login` avec `{ "email": "admin@cloudops.local", "password": "Password1!" }`.
2. Copier `accessToken`, cliquer **Authorize**, coller le jeton.
3. Exemples :
   - `GET /dashboard/summary?projectId=...` : les compteurs du dashboard.
   - `GET /monitoring/servers/{id}/metrics?from=...&to=...` : l'historique d'un serveur.
   - `GET /alerts?status=OPEN&severity=CRITICAL`.
   - `GET /servers/123` → **400** (id non UUID) ; `POST /servers` sans jeton → **401** ; avec le jeton du viewer → **403**.

Variante en ligne de commande :

```powershell
$api = "http://localhost:3001/api/v1"
$login = Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType "application/json" `
  -Body '{"email":"admin@cloudops.local","password":"Password1!"}'
$h = @{ Authorization = "Bearer $($login.accessToken)" }

Invoke-RestMethod -Uri "$api/dashboard/summary" -Headers $h | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri "$api/alerts?status=OPEN" -Headers $h | ConvertTo-Json -Depth 5
```

## 6. Montrer la qualité du code (dans `backend/`)

```powershell
npm run lint                   # ESLint + Prettier
npm run build                  # compilation TypeScript
npm test                       # tests unitaires
npm run test:cov               # avec la couverture (rapport dans coverage/)
npm run test:e2e               # tests e2e sur la vraie base (401, 403, 404, 409...)
```

Les tests e2e créent leurs propres données et les suppriment : ils passent aussi sur une base qui contient les données de démonstration.
Ils ajoutent toutefois quelques mesures simulées aux serveurs existants : refaire un `SEED_RESET` avant la soutenance si les tests ont tourné sur la même base.

Dans `frontend/` : `npm run lint` et `npm run build`.

## 7. Consulter la base

```powershell
cd backend
npm run prisma:studio          # http://localhost:5555
```

## 8. Arrêter

```powershell
# Ctrl+C dans les terminaux du backend et du frontend, puis :
docker compose stop            # les données restent dans le volume pgdata
```

Ne **pas** lancer `docker compose down -v` : l'option `-v` supprime le volume et donc toutes les données.

## Problèmes fréquents

| Symptôme | Cause / solution |
|---|---|
| `failed to connect to the docker API` | Docker Desktop n'est pas démarré |
| `Can't reach database server at localhost:5432` | Lancer `docker compose up -d db`, vérifier `DATABASE_URL` dans `backend/.env` |
| `JWT_SECRET` manquant au démarrage | `backend/.env` absent ou incomplet |
| Port 5432 déjà utilisé | Un autre PostgreSQL tourne : changer `POSTGRES_PORT` dans `.env` et le port dans `DATABASE_URL` |
| `@prisma/client did not initialize` | Lancer `npx prisma generate` dans `backend/` |
| Port 3001 déjà utilisé | Une autre instance du backend tourne encore : la fermer |
| Le seed affiche « déjà présentes » | Normal s'il a déjà tourné ; `SEED_RESET=true` pour tout recréer |
| Courbes vides sur le dashboard | Le seed date d'il y a plus de 24 h : refaire un `SEED_RESET`, ou choisir la période 7 jours |
| Le frontend appelle la mauvaise API (Docker) | `NEXT_PUBLIC_API_URL` est écrit au build : `docker compose up -d --build frontend` |
