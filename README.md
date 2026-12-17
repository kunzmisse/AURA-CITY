# AURA RP — by Nebula Studio

Prototype web jouable d'AURA RP : interface React, ville 3D Three.js, authentification Supabase et déploiement Render.

## Fonctionnalités présentes

- Site responsive avec identité visuelle noir / bleu / cyan.
- Inscription et connexion par e-mail avec Supabase Auth.
- Prototype de ville 3D généré dans Three.js.
- Personnage 3D contrôlable au clavier (ZQSD / WASD / flèches).
- Commandes tactiles de déplacement sur mobile.
- Structure initiale de profil joueur et rôle administrateur.
- Configuration Render Static Site avec réécriture SPA.

## Installation locale

1. Installer Node.js 20 ou plus récent.
2. Copier `.env.example` vers `.env.local`.
3. Renseigner les variables Supabase ci-dessous.
4. Installer et lancer :

```bash
npm install
npm run dev
```

## Configuration Supabase

Dans Supabase > SQL Editor, exécuter le contenu de `supabase/schema.sql`.

Dans les paramètres d'authentification Supabase, configurer les URL de redirection autorisées pour ton domaine Render et ton domaine local.

Variables d'environnement à définir dans Render :

- `VITE_SUPABASE_URL` = `https://vlzqrnncogyavtzvmuhu.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = ta clé publishable / anon publique.

Utiliser uniquement la clé publishable (ou anon legacy) côté navigateur. Ne jamais mettre la clé `service_role` dans le frontend, GitHub ou Render comme variable VITE_.

Tous les nouveaux comptes reçoivent le rôle `player` par défaut. Après inscription et vérification manuelle de la propriété du compte fondateur, attribuer le rôle administrateur une seule fois depuis le SQL Editor : `update public.profiles set role = 'admin' where lower(email) = lower('ADRESSE_FONDATRICE_VERIFIEE');`. Ne jamais confier cette opération au frontend ni baser l'autorisation sur une adresse simplement saisie.

## Déploiement Render

1. Dans Render, choisir New > Static Site.
2. Connecter GitHub et sélectionner `kunzmisse/AURA-CITY`.
3. Build command : `npm install && npm run build`.
4. Publish directory : `dist`.
5. Ajouter les deux variables Supabase ci-dessus.
6. Lancer le déploiement.

Le fichier `render.yaml` contient déjà les paramètres de build et la règle SPA.

## Limites du prototype

La ville actuelle est une scène 3D locale de démonstration. Les joueurs ne partagent pas encore la même session, les véhicules conduisibles, les missions et rémunérations de métiers, l'inventaire persistant, les animations avancées et les systèmes de modération complets restent à développer. Un serveur multijoueur autoritaire dédié sera nécessaire pour synchroniser les joueurs en temps réel ; Supabase/Postgres ne doit pas servir à synchroniser chaque image ou déplacement.

## Signature

**AURA RP — by Nebula Studio**


## Mise en service — ordre exact

### 1. Supabase SQL

Dans le tableau de bord Supabase, ouvre **SQL Editor > New query**.

1. Copie-colle tout le fichier `supabase/schema.sql` du dépôt et clique **Run**.
2. Crée une deuxième requête SQL.
3. Copie-colle tout le fichier `supabase/migrations/202612170001_aura_rp_core.sql` et clique **Run**.
4. Crée une troisième requête SQL et exécute `supabase/migrations/202612170002_aura_admin_api.sql`. Elle active les fonctions sécurisées utilisées par le tableau d'administration.
5. Crée une quatrième requête SQL et exécute `supabase/migrations/202612170003_aura_jobs.sql`. Elle crée l'historique des métiers et les fonctions sécurisées d'affectation.
6. Crée une cinquième requête SQL et exécute `supabase/migrations/202612170004_aura_job_missions.sql`. Elle ajoute les premières missions temporisées et un portefeuille AURA séparé, crédité uniquement par une fonction SQL. Cette version reste un prototype : elle ne vérifie pas encore un trajet ou une destination côté serveur.

Ces migrations créent les profils, les personnages, les signalements, les fonctions d'administration et les affectations de métiers persistantes. Les rôles, l'argent et les données sensibles sont protégés contre les modifications directes par un joueur connecté.

Après avoir créé ton compte fondateur et confirmé l'adresse e-mail, ouvre SQL Editor et exécute cette requête en remplaçant l'adresse par celle du compte que tu viens réellement de vérifier :

```sql
update public.profiles
set role = 'admin'
where lower(email) = lower('TON_EMAIL_FONDATEUR');
```

Vérifie le résultat :

```sql
select id, email, username, role
from public.profiles
where lower(email) = lower('TON_EMAIL_FONDATEUR');
```

Ne donne jamais le rôle admin à une adresse non vérifiée. Ne partage jamais la clé `service_role`.

### 2. Déploiement Render — quand le dépôt est prêt

Le fichier `render.yaml` définit deux services dans le même dépôt :

- `aura-rp` : site web statique (racine du dépôt, build `npm install && npm run build`, publication `dist`).
- `aura-rp-realtime` : serveur Node/Colyseus (dossier racine `server`, build `npm install && npm run build`, démarrage `npm start`, health check `/health`).

Dans Render, utilise **New > Blueprint**, connecte le dépôt GitHub `kunzmisse/AURA-CITY`, puis laisse Render lire `render.yaml`. Vérifie les deux services proposés avant de confirmer.

Variables à renseigner :
- Service web `aura-rp` :
  - `VITE_SUPABASE_URL` = URL du projet Supabase.
  - `VITE_SUPABASE_ANON_KEY` = clé publishable Supabase.
  - `VITE_GAME_SERVER_URL` = URL WebSocket publique du service temps réel, par exemple `wss://aura-rp-realtime.onrender.com` si Render attribue bien ce nom.
- Service `aura-rp-realtime` :
  - `SUPABASE_URL` = même URL Supabase.
  - `SUPABASE_ANON_KEY` = même clé publishable.

Ne mets pas de préfixe `VITE_` sur les secrets du serveur. N'ajoute jamais de clé `service_role` au site web.

Une fois les services créés, attends que les deux déploiements soient terminés. Vérifie `https://aura-rp-realtime.onrender.com/health` (adapte au domaine réel) : le résultat doit être un JSON avec `ok: true`. Si le domaine généré diffère, reporte l'URL WebSocket exacte dans `VITE_GAME_SERVER_URL`, puis redéploie le site web.

### 3. État fonctionnel et prochaines briques

Le serveur Colyseus authentifie les connexions avec le jeton Supabase et partage la présence ainsi que les positions des joueurs dans une salle AURA City. Le site dispose du prototype 3D et envoie les déplacements au serveur.

Ce n'est pas encore un jeu RP complet prêt à accueillir publiquement des joueurs : il reste à construire et tester les collisions et la physique côté serveur, les véhicules conduisibles, les métiers, l'économie transactionnelle, l'inventaire sécurisé, les animations, la création de personnage complète, les outils de modération opérationnels, les protections anti-triche et la montée en charge. La console d'administration actuelle est une première interface, pas encore une suite de modération complète. Ne lance pas de serveur public avant ces étapes et des tests de charge/sécurité.
