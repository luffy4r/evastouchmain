# Eva's Touch — site public

Site vitrine et checkout COD d'Eva's Touch, servi par **GitHub Pages** sur
`https://evastouch.shop`.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `index.html` | Site public : produit, variantes, panier, checkout |
| `admin.html` | Dashboard privé (`noindex, nofollow`) |
| `assets/admin.css` | Styles du dashboard |
| `assets/admin.js` | Logique du dashboard |
| `CNAME` | Domaine personnalisé `evastouch.shop` |
| `.nojekyll` | Publication GitHub Pages sans traitement Jekyll |

Le site public appelle l'API du backend sur :

```
https://eva-touch-cod-backend-jh4e.onrender.com/api
```

Le dashboard utilise la même API par défaut. Pour tester contre un backend
local :

```
https://evastouch.shop/admin.html?api=http://localhost:3000
```

## Déploiement

1. Pousser ce dépôt sur GitHub (`evastouchmain`).
2. Dans **Settings → Pages**, choisir :
   - Source : `Deploy from a branch`
   - Branch : `main` / dossier `/ (root)`
3. Vérifier que le domaine `evastouch.shop` est bien configuré (fichier
   `CNAME` + DNS chez le registrar).
4. Après chaque mise à jour, forcer le rechargement des assets
   (`admin.css?v=…`, `admin.js?v=…`) pour éviter le cache navigateur.

## Sécurité

- `admin.html` est en `noindex, nofollow`.
- Aucun lien admin visible sur le site, hormis le mini-logo en bas du menu.
- L'authentification et les données sensibles sont gérées par le backend privé
  (`evastouchback`), pas par ce dépôt.
