# MiSetupTracker 2.0

MiSetupTracker suit le matériel que tu possèdes et les achats que tu envisages. L’inventaire fonctionne localement. Un compte Firebase est facultatif pour retrouver les données sur plusieurs appareils.

## Prise en main

1. Choisis **Ajouter** pour saisir un composant. Le prix actuel et le prix payé sont des montants **par unité**. La quantité est un entier positif.
2. Rassemble des composants dans un groupe, par exemple un PC. Renseigne le prix payé pour l’ensemble si tu l’as acheté en lot.
3. Passe de **Groupes** à **Catégories**. En ordre manuel, sans filtre, déplace les poignées à la souris, au toucher ou avec les flèches du clavier.
4. Utilise **Bilan** pour afficher ou masquer les montants. Le choix reste sur cet appareil, comme le thème sombre, clair ou système.
5. Les actions d’import et d’export se trouvent dans la barre du haut ou le menu **⋮** sur mobile.

| Touche | Action |
| --- | --- |
| `/` | Rechercher par nom, marque, catégorie, groupe ou note, avec ou sans accents |
| `A` | Ajouter un composant |
| `,` | Ouvrir les réglages |
| `Échap` | Fermer la fiche ou le menu actif |
| Flèches | Parcourir un menu ou réordonner une poignée sélectionnée |

### Comprendre le bilan

Le bilan reste global pendant une recherche. Les valeurs possédées et souhaitées utilisent le prix actuel multiplié par la quantité. Le nombre d’éléments compte les unités. Les économies correspondent à la différence entre le prix actuel et le prix payé pour les achats réalisés.

Lorsqu’un groupe est entièrement possédé et qu’un prix de lot est renseigné, ce prix remplace les prix d’achat individuels. Par exemple, pour une valeur actuelle de 100 €, un achat individuel de 80 € et un prix de lot de 70 €, le bilan affiche 30 € d’économie. Tant qu’un élément est souhaité, seuls les achats individuels effectués sont pris en compte.

La fiche trace jusqu’à douze prix unitaires successifs, prix actuel compris. La liste conserve tous les anciens prix. Le graphique suit les relevés dans leur ordre de saisie et ne suppose aucun suivi automatique des boutiques.

## Sauvegarde et synchronisation

- **Exporter une sauvegarde JSON** conserve l’inventaire, les groupes, les catégories et les images intégrées. La session Firebase et les préférences propres à l’appareil restent séparées. Les bilans PNG et PDF servent à la consultation.
- Avant un import, une optimisation ou un remplacement par le cloud, l’application conserve l’inventaire précédent dans IndexedDB si une copie locale existe. **Réglages → Stockage local → Restaurer la sauvegarde locale** revient à cet état. La copie de secours est unique et susceptible d’être remplacée. Conserve aussi un export JSON hors du navigateur.
- La synchronisation existante utilise Firebase Authentication par e-mail et mot de passe et Realtime Database. La clé locale `setupTracker.v1`, la session `setupTracker.syncConfig`, le chemin `/users/<uid>/setupTracker` et le format `{state, updatedAt}` sont conservés.
- Si les deux versions changent, l’application propose de restaurer le cloud, de remplacer le cloud par la copie locale ou de suspendre la synchronisation. Pour reprendre après une annulation, utilise **Réglages → Synchroniser**. Avant de choisir, exporte le JSON si tu souhaites conserver la version locale séparément.
- Les écritures utilisent la révision du serveur, selon le [protocole conditionnel de Firebase](https://firebase.google.com/docs/database/rest/save-data#section-conditional-requests). Une révision manquante ou refusée interrompt l’envoi ou déclenche une nouvelle comparaison. Vérifie le statut dans les réglages.
- Un premier chargement en ligne sur HTTPS ou localhost prépare le mode hors ligne. Les URL d’images externes dépendent du réseau. Le bouton **Télécharger** permet de conserver une image quand sa source l’autorise. Les exports PNG et PDF fonctionnent sans CDN.

## Mise à niveau

Avant une mise en ligne, exporte une copie JSON depuis la version existante et conserve-la hors du dépôt. Garde la même adresse de site et le même profil de navigateur pour retrouver les données locales. La version 2.0 ne nécessite aucune modification du projet ni des règles Firebase. Vérifie les totaux et la synchronisation sur les appareils habituels. En cas d’écart, suspends la synchronisation et compare les deux versions avant de choisir.

## Développement

Le site est statique. Sers la racine du dépôt en HTTP local pour tester le service worker. Aucun outil de compilation ni dépendance d’exécution n’est nécessaire.

| Fichier | Responsabilité |
| --- | --- |
| index.html, styles.css | Écrans, dialogues, thèmes et adaptation aux tailles d’écran |
| app.js | Inventaire, calculs, rendu, interactions et préférences |
| storage.js, files.js | Validation, stockage, secours, import et export JSON, images |
| cloud.js | Authentification, flux temps réel et conflits |
| reports.js | Génération locale des bilans PNG et PDF |
| manifest.webmanifest, sw.js, icon.svg | Installation et fonctionnement hors ligne |

Consulte [l’historique](CHANGELOG.md), les [consignes du dépôt](AGENTS.md) et les [tests automatisés](tests/README.md).
