# MiSetupTracker 2.3.0

MiSetupTracker suit le matériel que tu possèdes et les achats que tu envisages. L’inventaire fonctionne localement. Un compte Firebase est facultatif pour retrouver les données sur plusieurs appareils.

## Installer l’application

Ouvre le site en HTTPS, puis **Réglages → Application**. La section affiche la version, le mode d’ouverture, la connexion réseau et la disponibilité hors ligne. Attends la mention **Disponible** avant de couper Internet.

- **iPhone ou iPad** — dans Safari, ouvre le partage, choisis **Sur l’écran d’accueil**, puis confirme l’ajout.
- **PC** — utilise **Installer MiSetupTracker** si le navigateur propose l’installation ou passe par le menu de Chrome ou Edge.
- **Mac** — utilise le menu d’installation du navigateur ou **Ajouter au Dock** dans les versions compatibles de Safari.

Le navigateur décide si une installation directe est possible. Sinon, le bouton affiche les instructions. Si l’application installée ouvre un espace vide, vérifie le compte avant toute synchronisation. Garde toujours un export JSON indépendant.

### Obtenir les mises à jour

L’application cherche une nouvelle version au lancement, au retour au premier plan, à la reconnexion et toutes les heures pendant l’utilisation. Dans **Réglages → Application**, tu peux aussi lancer une recherche, consulter les nouveautés ou renouveler le cache.

**Mettre à jour** active la version téléchargée, puis recharge l’application. **Plus tard** masque le bandeau pour la session. Le bouton reste disponible dans les réglages. Termine toute fiche ouverte avant de recharger. Les autres onglets proposent un rechargement sans interrompre une saisie. Si tu utilises encore la 2.0, ouvre une première fois le site en ligne et recharge-le pour accéder à ces commandes.

En cas de fichiers manquants, la réparation recharge les ressources statiques du site. Les données, les images intégrées, la corbeille et les autres applications de la même origine sont préservées.

## Prise en main

1. Choisis **Ajouter** pour saisir un composant. Le prix actuel et le prix payé sont des montants **par unité**. La quantité est un entier positif.
2. Rassemble des composants dans un groupe, par exemple un PC. Renseigne le prix payé pour l’ensemble si tu l’as acheté en lot.
3. Passe de **Groupes** à **Catégories**. En ordre manuel, sans filtre, déplace les poignées à la souris, au toucher ou avec les flèches du clavier.
4. Utilise **Bilan** pour afficher ou masquer les montants. Le choix reste sur cet appareil, comme le thème sombre, clair ou système.
5. Importe, exporte ou restaure une sauvegarde JSON dans **Réglages → Sauvegarde et données**. Les bilans PNG et PDF restent dans la barre du haut.

| Touche | Action |
| --- | --- |
| `/` | Rechercher par nom, marque, catégorie, groupe ou note, avec ou sans accents |
| `A` | Ajouter un composant |
| `,` | Ouvrir les réglages |
| `Échap` | Fermer la fiche ou le menu actif |
| Flèches | Parcourir un menu ou réordonner une poignée sélectionnée |

La vue et le tri restent mémorisés sur cet appareil. La barre du haut permet de retrouver le compte et l’état de la synchronisation. Une connexion réseau active ne garantit pas que le cloud a reçu les dernières modifications.

### Récupérer une fiche supprimée

Ouvre **Réglages → Corbeille** sur l’appareil et dans le profil ayant effectué la suppression. Les fiches restent récupérables pendant 30 jours. Restaurer une fiche la réintègre dans l’inventaire et la synchronisation habituelle. Les éléments de la corbeille restent dans ce navigateur et sont exclus de la sauvegarde JSON et de Firebase. Effacer les données du navigateur peut donc supprimer la corbeille. La suppression définitive et le vidage demandent confirmation.

### Comprendre le bilan

Le bilan reste global pendant une recherche. Les valeurs possédées et souhaitées utilisent le prix actuel multiplié par la quantité. Le nombre d’éléments compte les unités. Les économies correspondent à la différence entre le prix actuel et le prix payé pour les achats réalisés.

Lorsqu’un groupe est entièrement possédé et qu’un prix de lot est renseigné, ce prix remplace les prix d’achat individuels. Par exemple, pour une valeur actuelle de 100 €, un achat individuel de 80 € et un prix de lot de 70 €, le bilan affiche 30 € d’économie. Tant qu’un élément est souhaité, seuls les achats individuels effectués sont pris en compte.

La fiche trace jusqu’à douze prix unitaires successifs, prix actuel compris. La liste conserve tous les anciens prix. Le graphique suit les relevés dans leur ordre de saisie et ne suppose aucun suivi automatique des boutiques.

## Sauvegarde et synchronisation

### Accès par Google

Consulte [le guide de configuration Firebase](FIREBASE.md) avant la mise en ligne. Si tu as déjà un compte par e-mail, ouvre d’abord ta session habituelle et choisis **Réglages → Sauvegarde cloud → Associer Google**. Une fois l’association confirmée, le bouton **Continuer avec Google** permet de retrouver le même compte sur tes appareils. Le profil affiche le nom et la photo lorsque Google les fournit.

La configuration reste propre à chaque navigateur. Sur un nouvel appareil, renseigne l’URL de la base, la clé Web et vérifie l’ID de projet suggéré. La connexion Google nécessite Internet et un site HTTPS. L’application garde une seule session durable et conserve le mode e-mail.

### Gestion des données

- **Exporter une sauvegarde JSON** conserve l’inventaire, les groupes, les catégories et les images intégrées. La session Firebase et les préférences propres à l’appareil restent séparées. Les bilans PNG et PDF servent à la consultation.
- Avant un import, une optimisation ou un remplacement par le cloud, l’application conserve l’inventaire précédent dans IndexedDB si une copie locale existe. **Réglages → Stockage local → Restaurer la sauvegarde locale** revient à cet état. La copie de secours est unique et susceptible d’être remplacée. Conserve aussi un export JSON hors du navigateur.
- La synchronisation existante utilise Firebase Authentication par e-mail et mot de passe et Realtime Database. La clé locale `setupTracker.v1`, la session `setupTracker.syncConfig`, le chemin `/users/<uid>/setupTracker` et le format `{state, updatedAt}` sont conservés.
- Si les deux versions changent, l’application propose de restaurer le cloud, de remplacer le cloud par la copie locale ou de suspendre la synchronisation. Pour reprendre après une annulation, utilise **Réglages → Synchroniser**. Avant de choisir, exporte le JSON si tu souhaites conserver la version locale séparément.
- Les écritures utilisent la révision du serveur, selon le [protocole conditionnel de Firebase](https://firebase.google.com/docs/database/rest/save-data#section-conditional-requests). Une révision manquante ou refusée interrompt l’envoi ou déclenche une nouvelle comparaison. Vérifie le statut dans les réglages.
- Un premier chargement en ligne sur HTTPS ou localhost prépare le mode hors ligne. Les URL d’images externes dépendent du réseau. Le bouton **Télécharger** permet de conserver une image quand sa source l’autorise. Les exports PNG et PDF fonctionnent sans CDN.

## Mise à niveau

Avant une mise en ligne, exporte une copie JSON depuis la version existante et conserve-la hors du dépôt. Garde la même adresse de site et le même profil de navigateur pour retrouver les données locales. Conserve le projet Firebase et les règles existantes. Pour utiliser Google, active ce fournisseur et vérifie les domaines autorisés en suivant [le guide Firebase](FIREBASE.md). Vérifie les totaux et la synchronisation sur les appareils habituels. En cas d’écart, suspends la synchronisation et compare les deux versions avant de choisir.

## Développement

Le site est statique. Sers la racine du dépôt en HTTP local pour tester le service worker. Aucun outil de compilation n’est nécessaire. Le module facultatif de connexion Google charge le SDK Firebase à l’ouverture des réglages.

| Fichier | Responsabilité |
| --- | --- |
| index.html, styles.css | Écrans, dialogues, thèmes et adaptation aux tailles d’écran |
| app.js | Inventaire, calculs, rendu, interactions et préférences |
| storage.js, files.js | Validation, stockage, secours, import et export JSON, images |
| cloud.js | Authentification, flux temps réel et conflits |
| google.js | Connexion Google, profil et association à un compte existant |
| reports.js | Génération locale des bilans PNG et PDF |
| resale.js | Observations d’occasion, estimation et bilan de revente |
| pwa.js, manifest.webmanifest, sw.js, icon.svg, icon-*.png | Installation, mise à jour et fonctionnement hors ligne |
| profile.js | Compte, état réseau et synchronisation dans la barre du haut |

Consulte [l’historique](CHANGELOG.md), les [consignes du dépôt](AGENTS.md) et les [tests automatisés](tests/README.md).

## Diagnostic Firebase depuis la version 2.0.1

Dans les réglages de synchronisation, ouvre le diagnostic puis copie le rapport. Si le presse-papiers est indisponible, copie le texte sélectionné. Les dix derniers événements restent en mémoire. Le rapport indique notamment le mode PWA, le réseau, la méthode HTTP, le statut et la validité de la révision. Il exclut les URL, identifiants, valeurs ETag, jetons et données des fiches.

La lecture demande la révision avec X-Firebase-ETag. L’écriture utilise If-Match sans print=silent. La réponse peut donc être plus volumineuse. Une écriture réussie peut ne pas renvoyer de révision. La prochaine écriture relira la base. En cas de conflit, conserve les copies des appareils avant de choisir la version à retenir. Le profil provient de Firebase Authentication. La visibilité des économies suit les fiches, tandis que le thème reste local.

## Personnalisation du profil

Dans les réglages, ouvre **Personnaliser mon profil** dans la section **Sauvegarde cloud**. Choisis un nom affiché et une photo JPEG, PNG ou WebP. La photo est recadrée et redimensionnée sur l’appareil. Une fois connecté, le profil est partagé entre tes appareils. Le mode local garde ses propres réglages. Pour publier un profil enregistré avec la 2.2, ouvre la personnalisation et enregistre-le une fois. La lecture cloud est relancée à l’ouverture de la section et au retour sur l’application. Pour modifier le profil du compte, une connexion est nécessaire. **Rétablir le profil par défaut** permet de retrouver le nom et la photo Google, lorsqu’ils sont disponibles.

Si un appareil affiche encore l’ancienne photo, utilise **Actualiser le profil**. Si le cloud contient un profil sans photo et que cet appareil avait une photo, **Réutiliser la photo de cet appareil**, puis **Enregistrer le profil**, permet de la publier.

## Installer les deux applications dans Edge

MiSetupTracker et MiWatchList ont des identifiants d’installation distincts. Pour remplacer un ancien raccourci partagé, exporte d’abord les données, puis retire le raccourci depuis `edge://apps` en laissant décochée toute option de suppression des données. Ouvre ensuite [la page de MiSetupTracker](https://minarypro.github.io/MiSetupTracker/) dans Edge et utilise le bouton d’installation de la barre d’adresse. Répète l’opération depuis la page de MiWatchList.

## Brouillon de fiche

La croix ou **Échap** ferme la fiche. Une modification non enregistrée demande confirmation. Le brouillon reste dans l’onglet lorsqu’on passe à une autre application. Si le navigateur conserve la session de cet onglet, le brouillon réapparaît après rechargement. Si la fiche d’origine a changé entre-temps, la reprise propose de créer une nouvelle fiche. Enregistre le produit avant de fermer définitivement l’onglet. Le brouillon ne fait pas partie des exports ni des données cloud.

## Estimer la revente

Dans une fiche, ouvre **Estimation d’occasion**. Indique la référence et la variante exactes, l’état et jusqu’à douze comparables. Garde le même périmètre que le produit vendu, par exemple la même capacité, les mêmes accessoires et des prix unitaires en euros hors livraison. Saisis le prix conclu et la date de vente, ou le prix demandé et la date de consultation d’une annonce active. L’application utilise les ventes si elle en dispose, sinon les annonces. Elle calcule la médiane et indique les bornes observées, la date du relevé le plus récent, les liens effectivement utilisés et la fiabilité. Une fiabilité bonne demande au moins cinq ventes relativement proches et une vente récente. Les relevés de plus de 180 jours sont exclus. Sans source récente ni correction, la valeur reste inconnue.

Une correction manuelle datée avec motif et fourchette remplace temporairement le résultat. Elle expire après 180 jours. Une valeur de zéro peut être saisie volontairement, par exemple pour une pièce sans valeur marchande. Elle reste identifiable comme estimation manuelle.

Le bilan couvre les fiches **possédées** et multiplie les montants unitaires par la quantité. Marque comme inclus un accessoire déjà compris dans la valeur d’un autre produit possédé du même groupe. Le bilan ne l’ajoute pas une deuxième fois. Un prix de lot entièrement possédé remplace la somme des prix d’achat individuels. L’achat et la revente affichent chacun leur sous-total connu. L’écart est la revente moins l’achat. La décote est la perte rapportée à l’achat lorsque ce total est positif. Ils comparent uniquement les produits dont les deux montants sont connus. Un lot acheté à un prix global doit avoir une estimation complète avant d’entrer dans cette comparaison. Aucun prix d’achat enregistré n’est modifié.

### Sources et automatisation

- Le lien dans la fiche ouvre les ventes terminées eBay dans un autre onglet et transmet seulement le modèle que tu as saisi. Pour vérifier le prix conclu ou chercher des ventes plus anciennes, eBay propose Product Research dans le Hub vendeur. [Aide eBay sur Product Research](https://www.ebay.com/help/selling/selling-tools/terapeak-research-and-SEO?id=4853)
- L’API eBay Browse peut rechercher des annonces actives par référence ou mot-clé. L’accès en production demande une approbation et OAuth. Une intégration GitHub Pages nécessiterait un service de confiance pour les secrets d’application. L’API Marketplace Insights qui donne des informations sur les ventes reste restreinte. Les annonces actives seules ne garantissent pas le montant réellement payé. [Exigences eBay](https://developer.ebay.com/api-docs/buy/static/buy-requirements.html) · [Filtres eBay et restrictions](https://developer.ebay.com/api-docs/buy/static/ref-buy-browse-filters.html)
- Leboncoin restreint l’extraction automatisée dans ses conditions. Back Market fournit des devis de reprise pour certains appareils. Un devis de professionnel peut servir de référence pour une correction manuelle, avec son contexte dans le motif. [Conditions Leboncoin](https://www.leboncoin.fr/dc/cgu) · [Reprise Back Market](https://www.backmarket.fr/fr-fr/buyback/upgrade)

Cette version automatise le calcul à partir des prix relevés par l’utilisateur. Elle fonctionne sans collecte automatique des annonces, sans nouvelle API et sans clé à configurer.
