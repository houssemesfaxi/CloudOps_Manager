# Guide de démonstration sur AWS

Déployer CloudOps Manager sur AWS avec une commande, le présenter (application, puis architecture), provoquer une panne en direct, puis tout supprimer.

Ce guide complète le [guide local](demo-guide.md), qui détaille chaque écran de l'application. Les commandes sont pour **PowerShell**, à lancer depuis la racine du dépôt.

![Architecture AWS](images/aws-architecture.gif)

## Le jour de la démonstration, en bref

| Quand | Quoi |
|---|---|
| 45 min avant | Démarrer le lab, copier les identifiants, lancer `.\infra\deploy.ps1 -Public` (environ 10 minutes) |
| 15 min avant | Se connecter au site, ouvrir les onglets de la console AWS (partie 4) |
| Pendant | Application (partie 3), architecture (partie 4), panne en direct (partie 5) |
| Juste après | `.\infra\destroy.ps1` |

---

## 1. Préparer

### Une seule fois

- Docker Desktop, Git, [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) et [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 ou plus.
- Si PowerShell refuse d'exécuter les scripts : `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### À chaque séance

1. Dans AWS Academy, ouvrir le **Learner Lab**, cliquer **Start Lab** et attendre le point vert.
2. **AWS Details** → *AWS CLI* → **Show**, puis copier le bloc dans le fichier `~/.aws/credentials` (sous Windows : `C:\Users\<nom>\.aws\credentials`). Ces identifiants changent à chaque séance.
3. Démarrer Docker Desktop.

> Ne jamais copier ces identifiants dans le dépôt, ni les montrer à l'écran.

## 2. Déployer

```powershell
.\infra\deploy.ps1 -Public
```

| Option | Effet |
|---|---|
| *(aucune)* | Seule votre adresse IP peut ouvrir le site : à utiliser pour les tests |
| `-Public` | Tout le monde peut ouvrir le site : pour la démonstration |
| `-Yes` | Ne demande pas de confirmation |
| `-KeepBroken` | Garde un serveur en erreur au lieu de le remplacer, pour lire ses logs |

Le script :

1. vérifie les identifiants et Docker ;
2. crée le bucket S3 qui garde l'état Terraform, s'il n'existe pas ;
3. crée le registre d'images (ECR) ;
4. construit et envoie les deux images Docker, seulement si le code a changé ;
5. affiche le plan Terraform et demande de répondre `yes` ;
6. attend que les deux serveurs soient sains, puis affiche l'adresse, les comptes et le mot de passe.

Durée : environ **10 minutes**, surtout à cause de la base de données (compter quelques minutes de plus la première fois, pour construire et envoyer les images). On peut relancer la commande sans risque : si rien n'a changé, elle ne modifie rien et se termine en 1 min 20.

Pour revoir l'adresse et le mot de passe plus tard :

```powershell
terraform "-chdir=infra/app" output -raw url
terraform "-chdir=infra/app" output -raw demo_password
```

## 3. Présenter l'application (8 à 10 min)

Ouvrir l'adresse affichée (en `http://`) et se connecter en `admin@cloudops.local`. Les données de démonstration sont déjà là.

| Écran | À montrer | À dire |
|---|---|---|
| Connexion | La page de connexion | Next.js affiche les pages, NestJS vérifie le mot de passe et renvoie un jeton JWT |
| Dashboard | Compteurs, courbes, filtre « Boutique en ligne » | Les chiffres sont calculés par l'API à partir de PostgreSQL |
| Projets | « Boutique en ligne » : 3 environnements, 3 membres | Supprimer un environnement qui contient des serveurs est refusé (409) |
| Serveurs | `web-prod-02` hors ligne, recherche, filtres | Pagination et filtres sont faits par l'API |
| Monitoring | `db-prod-01` : courbes et seuils | Une mesure toutes les 30 s, **simulée** : l'application ne surveille pas de vrais serveurs |
| Alertes | Acquitter puis résoudre un incident | Les règles sont vérifiées chaque minute |
| Rôles | Se connecter en `viewer@cloudops.local` | Les boutons disparaissent, et l'API refuse aussi l'action (403) |
| Swagger | `<adresse>/api/docs` | Toutes les routes, testables avec le jeton |

Le détail de chaque écran est dans le [guide local, partie 4](demo-guide.md#4-scénario-de-démonstration-interface-web).

**Point à souligner :** deux copies de l'API tournent en même temps. Pour ne pas écrire chaque mesure deux fois, elles se réservent chaque tour dans la base (table `scheduler_runs`), et un index unique dans la base empêche d'ouvrir deux fois la même alerte.

## 4. Présenter l'architecture (5 à 7 min)

Commencer par le schéma animé ci-dessus, puis montrer les vrais services dans la console AWS (bouton **AWS** du lab, région **N. Virginia / us-east-1**).

| Console | À montrer | À dire |
|---|---|---|
| VPC → *Your VPCs* → `cloudops-vpc` → **Resource map** | 6 sous-réseaux, 2 zones | Trois niveaux : public, serveurs, base. La base n'a aucune route vers Internet |
| EC2 → *Load Balancers* → `cloudops-alb` → **Listeners and rules** | La règle `/api/*` | Un seul point d'entrée : `/api/*` va à NestJS (3001), le reste à Next.js (3000) |
| EC2 → *Target Groups* → `cloudops-api` → **Targets** | 2 cibles *healthy* | Le load balancer teste chaque serveur toutes les 10 s |
| EC2 → *Auto Scaling Groups* → `cloudops-asg` → **Activity** | 2 serveurs, un par zone | Il garde toujours 2 serveurs et remplace celui qui tombe |
| EC2 → *Security Groups* | `cloudops-alb`, `cloudops-app`, `cloudops-db` | Chaque niveau n'accepte que le précédent. Pas de SSH |
| RDS → *Databases* → `cloudops-db` | *Publicly accessible : No* | PostgreSQL géré, connexion chiffrée |
| ECR → *Repositories* | `cloudops-backend`, `cloudops-frontend` | Les serveurs téléchargent ces images au démarrage |
| Systems Manager → *Parameter Store* | Les 3 paramètres `/cloudops/...` | Secrets chiffrés, générés par Terraform. **Ne pas cliquer sur « Show »** |
| S3 → `cloudops-tfstate-...` | Les 2 fichiers d'état | État partagé, versionné et verrouillé pendant une modification |

Dans le code, ouvrir `infra/app/` : un fichier par sujet (`network.tf`, `security.tf`, `database.tf`, `alb.tf`, `compute.tf`).

### Questions probables

- **Pourquoi pas de HTTPS ?** Il faut un nom de domaine et un certificat, ou CloudFront, que le Learner Lab refuse. En production : un domaine, un certificat ACM gratuit et l'écoute sur le port 443.
- **Pourquoi pas de CDN ?** Même raison. Next.js demande déjà aux navigateurs de garder les fichiers statiques en cache.
- **Et si la base tombe ?** Le site ne marche plus : elle est sur une seule zone, limite du lab. En production : l'option Multi-AZ.
- **Pourquoi les serveurs ont-ils une adresse publique ?** Pour télécharger leurs images sans payer une passerelle NAT. Leur groupe de sécurité refuse tout ce qui ne vient pas du load balancer.
- **Pourquoi pas de cache Redis ?** L'application n'en a pas besoin : ce serait un coût sans effet.
- **Combien ça coûte ?** Environ 0,11 $ par heure, soit 2,60 $ si on l'oublie une journée.

## 5. Démonstration : un serveur tombe en panne (6 à 8 min)

Préparer **deux fenêtres PowerShell**.

**Fenêtre 1** : appeler le site chaque seconde.

```powershell
$url = terraform "-chdir=infra/app" output -raw url
while ($true) {
  try { $r = (Invoke-WebRequest "$url/api/v1/health" -UseBasicParsing -TimeoutSec 5).StatusCode } catch { $r = "ECHEC" }
  "$(Get-Date -Format HH:mm:ss)  $r"
  Start-Sleep 1
}
```

**Fenêtre 2** : supprimer un des deux serveurs, comme une vraie panne.

```powershell
$env:AWS_DEFAULT_REGION = "us-east-1"
$id = aws ec2 describe-instances --filters "Name=tag:Project,Values=cloudops" "Name=instance-state-name,Values=running" --query "Reservations[0].Instances[0].InstanceId" --output text
aws ec2 terminate-instances --instance-ids $id
```

Ce qu'on observe (mesuré pendant nos tests) :

| Moment | Ce qui se passe |
|---|---|
| 0 s | Le serveur est supprimé |
| 0 à 20 s | Quelques appels échouent (`ECHEC`) : le load balancer n'a pas encore vu la panne |
| 20 s | Le serveur en panne est écarté : **plus aucune erreur**, le site tourne sur un seul serveur |
| environ 2 min | Le groupe Auto Scaling lance un remplaçant, visible dans l'onglet **Activity** |
| environ 5 min | Le nouveau serveur est prêt : de nouveau 2 cibles *healthy*, sans aucune action |

Sur 574 appels pendant le test, 10 ont échoué, tous dans les 20 premières secondes. Aucune donnée perdue : elles sont dans la base, pas sur les serveurs.

Pendant l'attente, naviguer dans l'application : elle continue de fonctionner. Montrer aussi l'onglet **Activity** du groupe Auto Scaling et les cibles du target group.

`Ctrl+C` dans la fenêtre 1 pour arrêter.

## 6. Tout supprimer

```powershell
.\infra\destroy.ps1
```

Répondre `yes`. Durée : environ **4 minutes**. Le script vérifie ensuite qu'il ne reste ni serveur, ni disque, ni réseau, ni load balancer, ni base. Les données sont perdues, c'est voulu : elles sont recréées au prochain déploiement.

Il garde les images Docker et l'état Terraform (quelques centimes) pour aller plus vite la fois suivante. À la **fin du projet**, tout effacer :

```powershell
.\infra\destroy.ps1 -All
```

> Ne pas compter sur la fin du lab pour tout arrêter : la base et le load balancer peuvent continuer à consommer le crédit.

## 7. Problèmes fréquents

| Symptôme | Solution |
|---|---|
| `AWS refuses the credentials` | Le lab est arrêté ou les identifiants ont expiré : refaire la partie 1 |
| `Docker is not running` | Démarrer Docker Desktop et attendre la baleine verte |
| Le site ne s'ouvre pas depuis un autre appareil ou un autre Wi-Fi | Déployé sans `-Public` : relancer `.\infra\deploy.ps1 -Public` (moins de 2 minutes) |
| Le navigateur affiche une erreur de certificat ou ne répond pas | Il a mis `https://` : écrire l'adresse avec `http://` |
| Les serveurs ne deviennent pas *healthy* | Relancer avec `-KeepBroken`, puis EC2 → le serveur → **Connect** → *Session Manager* : `sudo cat /var/log/cloudops-boot.log` et `sudo docker logs api` |
| `Error acquiring the state lock` | Une exécution a été coupée : `terraform "-chdir=infra/app" force-unlock <ID affiché>`, puis relancer |
| Les identifiants expirent pendant une exécution | Les renouveler, débloquer l'état si besoin (ligne au-dessus), relancer la même commande |

## 8. Plan B

Si AWS ou le réseau ne répond pas le jour même, faire la démonstration en local avec Docker, préparé **avant** la soutenance :

```powershell
docker compose up -d --build
docker compose exec backend npx prisma db seed
```

Puis suivre le [guide local](demo-guide.md), et présenter l'architecture avec le schéma animé.
