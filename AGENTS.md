# MiSetupTracker

Application web personnelle en français, utilisable hors ligne. Dépôt MinaryPro/MiSetupTracker. La racine contient tout le site, sans compilation. Ces consignes adaptent celles de MiWatchList à la gestion de matériel.

## Avant toute modification

- Lire README.md, les modules concernés et les tests existants.
- Préserver les catégories intégrées et personnalisées, les groupes, les quantités, les statuts, les prix et leur historique, les images, les notes, les liens, l’ordre manuel, les préférences et la compatibilité des anciens exports JSON.
- Conserver les vues Groupes et Catégories, le bilan, les exports PNG et PDF, les thèmes, les raccourcis clavier et les usages tactiles. Vérifier les écrans iPhone, iPad en portrait et paysage, Mac et PC. Respecter `prefers-reduced-motion`. Éviter de recréer la grille entière pour une fiche inchangée dans le classement.
- Ne pas modifier le projet ou les règles Firebase, l’adresse du site, les clés de stockage, le chemin ou le format des sauvegardes cloud sans migration testée et accord du propriétaire. Si un fichier site-config.js existe, le conserver à l’identique sauf demande explicite.
- Ne jamais publier de données personnelles, sauvegardes, secrets ou jetons. Limiter le cache du service worker aux ressources statiques du site.
- Protéger les copies de secours et les conflits de synchronisation. Ne jamais écraser une version après une annulation ou valider un échec comme un succès. Distinguer une clé locale absente d’un inventaire volontairement vidé.

## Vérifications

- Installer les dépendances décrites dans tests/README.md. Exécuter `node --test --test-concurrency=1 "tests/*.spec.cjs"` depuis la racine. Vérifier aussi WebKit pour les changements d’interface.
- Ajouter ou mettre à jour les tests de chaque correction. Utiliser uniquement des données fictives, des réponses réseau simulées et des serveurs locaux. Ne jamais tester avec un vrai compte Firebase.
- Indiquer les contrôles non réalisés. Une mesure automatisée ne garantit pas les performances sur un appareil physique.

## Livraison

- Synchroniser les versions de index.html, du libellé appVersion, des paramètres de cache, de manifest.webmanifest et de sw.js. Conserver l’URL stable de sw.js dans pwa.js pour les mises à jour. Vérifier la liste de précache et la migration. Mettre à jour README.md et CHANGELOG.md.
- Communiquer au propriétaire les actions requises avant tout envoi. Travailler sur une branche dédiée et ouvrir une Pull Request décrivant les changements, les vérifications et les limites.
- Ne pas fusionner dans main ni publier sans demande explicite du propriétaire. Conserver ses changements et les fichiers étrangers à la demande.
