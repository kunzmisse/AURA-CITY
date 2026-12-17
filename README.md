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

La ville actuelle est une scène 3D locale de démonstration. Les joueurs ne partagent pas encore la même session, les véhicules conduisibles, les métiers, l'inventaire persistant, les animations avancées et les systèmes de modération complets restent à développer. Un serveur multijoueur autoritaire dédié sera nécessaire pour synchroniser les joueurs en temps réel ; Supabase/Postgres ne doit pas servir à synchroniser chaque image ou déplacement.

## Signature

**AURA RP — by Nebula Studio**
