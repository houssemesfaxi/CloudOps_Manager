# Déploiement sur une VM (RF-DEP-3)

L'application tourne en 3 conteneurs décrits dans `docker-compose.yml` :

| Service | Image | Port | Rôle |
|---|---|---|---|
| `db` | `postgres:16-alpine` | 5432 | Base PostgreSQL, données dans le volume `pgdata` |
| `backend` | `backend/Dockerfile` | 3001 | API NestJS ; applique les migrations au démarrage |
| `frontend` | `frontend/Dockerfile` | 3000 | Next.js (sortie `standalone`) |

```
Navigateur ──► :3000  frontend (pages)
           └─► :3001  backend /api/v1 ──► db:5432 (réseau Docker interne)
```

Le navigateur appelle l'API **directement** : `NEXT_PUBLIC_API_URL` et `CORS_ORIGIN` doivent donc contenir l'adresse publique de la VM, pas `localhost`.

## 1. La VM

- Ubuntu 24.04 LTS, 2 vCPU, 2 à 4 Go de RAM, 20 Go de disque (le build du frontend demande environ 1,5 Go de RAM)
- Ports entrants à ouvrir (pare-feu du cloud / groupe de sécurité) : **22** (SSH), **3000** (frontend), **3001** (API)
- Ne **pas** ouvrir le port 5432 : la base reste accessible seulement aux conteneurs

## 2. Installer Docker

```bash
sudo apt update && sudo apt install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER     # puis se déconnecter / reconnecter
docker --version && docker compose version
```

## 3. Récupérer le projet

```bash
git clone https://github.com/houssemesfaxi/CloudOps_Manager.git
cd CloudOps_Manager
git checkout main
```

## 4. Configurer `.env`

```bash
cp .env.example .env
nano .env
```

À changer (remplacer `203.0.113.10` par l'IP publique de la VM) :

| Variable | Valeur |
|---|---|
| `POSTGRES_PASSWORD` | mot de passe fort, **lettres et chiffres seulement** (il est inséré dans une URL) |
| `JWT_SECRET` | chaîne aléatoire longue : `openssl rand -hex 32` |
| `CORS_ORIGIN` | `http://203.0.113.10:3000` |
| `NEXT_PUBLIC_API_URL` | `http://203.0.113.10:3001/api/v1` |

`DATABASE_URL` n'est pas utilisée par Docker : le conteneur `backend` construit la sienne avec l'hôte `db`.
Pour fermer l'accès externe à la base, mettre `POSTGRES_PORT=127.0.0.1:5432` (le port n'écoute plus que sur la VM).

## 5. Lancer

```bash
docker compose up -d --build
docker compose ps                 # db et backend "healthy", frontend "running"
docker compose logs -f backend    # "All migrations have been successfully applied", puis "API: ..."
```

Vérifier :
- `curl http://localhost:3001/api/v1/health` sur la VM : `{"status":"ok",...}`
- `http://203.0.113.10:3000` dans un navigateur : page de connexion
- `http://203.0.113.10:3001/api/docs` : Swagger

Le premier compte inscrit devient ADMIN : le créer tout de suite après le déploiement.

## 6. Mettre à jour

```bash
git pull
docker compose up -d --build      # reconstruit les images, applique les nouvelles migrations
docker image prune -f             # supprime les anciennes images
```

Après un changement de `NEXT_PUBLIC_API_URL`, le frontend doit être reconstruit (`docker compose up -d --build frontend`) : la valeur est écrite dans le JavaScript au moment du build.

## 7. Sauvegarde de la base

```bash
# Sauvegarde
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup.sql
# Restauration
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"' < backup.sql
```

## 8. Problèmes fréquents

| Symptôme | Cause / solution |
|---|---|
| La page s'affiche mais « API injoignable » | `NEXT_PUBLIC_API_URL` pointe sur `localhost` ou le port 3001 est fermé ; corriger puis reconstruire le frontend |
| Erreur CORS dans la console du navigateur | `CORS_ORIGIN` différent de l'adresse tapée dans le navigateur (IP, port, http/https) ; `docker compose up -d backend` |
| `backend` redémarre en boucle | `docker compose logs backend` : souvent un mauvais `POSTGRES_PASSWORD` (le volume garde l'ancien mot de passe ; `docker compose down -v` remet la base à zéro) |
| Le build du frontend est tué (`Killed`) | VM avec trop peu de RAM : ajouter un swap de 2 Go ou prendre une VM plus grande |
| `JWT_SECRET must be set in .env` | variable absente du `.env` à la racine |

Commandes utiles : `docker compose restart backend`, `docker compose down` (arrête, garde les données), `docker compose down -v` (**supprime** les données).
