# Tests de MiSetupTracker

## Exécution

La suite utilise le lanceur de tests de Node.js et pilote un navigateur sans interface graphique via Playwright. Elle a été exécutée avec Node.js 22.16 sous Google Chrome et WebKit. Les outils de test ne participent pas au fonctionnement du site.

Depuis la racine du dépôt, avec Node.js 22.16 ou plus récent, npm et Chrome installés, exécuter ces commandes.

```sh
npm install --no-save --package-lock=false playwright-core@1.55.1
node --test --test-concurrency=1 "tests/*.spec.cjs"
```

La variable d’environnement `CHROME_PATH` permet d’indiquer un autre exécutable Chromium. Pour relancer seulement les sauvegardes, exécuter `node --test tests/backup.spec.cjs`. Un échec produit un code de sortie non nul.

Pour vérifier également le moteur WebKit avec PowerShell, exécuter les commandes suivantes à la racine.

```powershell
node node_modules/playwright-core/cli.js install webkit
$env:BROWSER = 'webkit'
node --test --test-concurrency=1 "tests/*.spec.cjs"
Remove-Item Env:BROWSER
```

Le test hors ligne coupe le serveur local avant de recharger la page. L’exécution de WebKit sur ordinateur ne reproduit pas toutes les particularités de Safari sur iOS.

## Ce qui est vérifié

| Fichier | Parcours |
| --- | --- |
| `inventory.spec.cjs` | Ajout, duplication, modification, suppression, quantités, historique, groupes, catégories, réorganisation à la souris, tris, recherche, filtres et bilan |
| `advanced.spec.cjs` | Remises sur un groupe partiellement acheté, centimes, navigation et réorganisation au clavier, conservation des cartes pendant l’édition de 300 fiches |
| `backup.spec.cjs` | Anciens JSON, refus d’un fichier invalide, annulation et restauration, quota plein, conflits entre onglets, images, export PNG et structure d’un PDF multipage |
| `layout.spec.cjs` | Sept dimensions de 320 × 568 à 1440 × 900, portrait et paysage, commandes tactiles, menus, focus, raccourcis, thèmes, animations réduites |
| `cloud.spec.cjs` | Connexion Firebase simulée, synchronisation, conflits, révision distante, renouvellement de session et échecs de sauvegarde |
| `google.spec.cjs` | SDK simulé, connexion, profil, association, UID et projet, refus, annulation et retour à l’e-mail |
| `pwa.spec.cjs` | Syntaxe JavaScript, références locales, cohérence des versions, précache, mise à niveau et rechargement hors ligne |

## Isolation et limites

Chaque test d’interface lance un contexte de navigation vierge avec des données fictives. Les requêtes à `https://app.test/MiSetupTracker/` sont satisfaites depuis le dossier local. Les autres requêtes sont bloquées ou reçoivent une réponse simulée. Le test du service worker démarre son propre serveur sur `127.0.0.1` avec un port libre, puis simule le mode hors ligne. Les tests ne demandent ni compte, ni clé Firebase, ni sauvegarde personnelle.

Les dimensions iPhone, iPad, PC et Mac sont des simulations de fenêtre. La gestuelle et les claviers virtuels des appareils physiques, l’installation sur l’écran d’accueil et les règles de la base Firebase réelle restent à vérifier séparément.

## Régression Firebase et PWA

Les scénarios de cloud.spec.cjs utilisent des réponses fictives, dont les erreurs 400, 401, 403, 412, les révisions absentes ou invalides, les coupures, les éditions concurrentes et la copie du diagnostic. pwa.spec.cjs utilise un serveur local sous un sous-dossier, puis vérifie la réouverture hors ligne. Les dimensions tactiles et WebKit ne valident pas Safari sur appareil réel. Firefox utilise le tactile sans émulation isMobile.
