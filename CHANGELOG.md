# Historique de MiSetupTracker

## 2.3.0 — Brouillons et valeur d’occasion

- Fermeture explicite des fiches, confirmation avant abandon et récupération du brouillon de l’onglet.
- Estimations d’occasion sourcées à partir de comparables, correction manuelle et bilan à couverture explicite.
- Import et export JSON regroupés dans Sauvegarde et données.

## 2.2.3 — Installation dans Edge

- Identifiant d’installation dédié à MiSetupTracker pour cohabiter avec MiWatchList sur GitHub Pages.

## 2.2.2 — Photo de profil

- Actualisation du profil depuis ses réglages ou le bouton de synchronisation.
- Aperçu de la photo reçue et récupération explicite d’une photo locale si le cloud n’en contient aucune.

## 2.2.1 — Synchronisation du profil

- Synchronisation du nom et de la photo du compte dans un nœud Firebase distinct, avec protection contre les écritures concurrentes.

## 2.2 — Personnalisation du profil

- Nom affiché et photo locale, personnalisables pour chaque compte et en mode local. Réinitialisation vers le profil Google ou le profil par défaut.

## 2.1.1 — Compatibilité des révisions Firebase

- Accepte les révisions Firebase non citées au format Base64 et conserve leur valeur exacte dans If-Match. Les jokers, révisions faibles et listes restent refusés.

## 2.1 — Installation, mises à jour et récupération

- Section Application dans les réglages avec mode d’ouverture, disponibilité hors ligne, installation guidée ou native et historique des versions.
- Vérifications automatiques et manuelles. Activation immédiate ou différée, avec protection des fiches ouvertes et des saisies dans les autres onglets.
- Renouvellement du cache de l’application sans effacer les données. Icônes PNG de 180, 192 et 512 pixels.
- Profil Google, état réseau et suivi de la synchronisation dans l’en-tête.
- Corbeille locale de 30 jours par compte, restauration et vidage après confirmation.
- Vue et tri conservés localement. Le format Firebase et les anciens exports restent compatibles.

## 2.0.1 — Synchronisation Firebase

- Suppression de print=silent sur le PUT conditionnel. Vérification des révisions et nouvelle comparaison après un conflit HTTP 412.
- Protection des changements locaux en cas de coupure, de suppression distante ou de versions divergentes de même date.
- Diagnostic copiable et expurgé dans les réglages. Renouvellement du cache statique.

## 2.0 — Proposition du 19 décembre 2026

### Inventaire et prix

- Accès direct à l’ajout de matériel, création du premier groupe à vide et duplication d’une fiche sans altérer l’original.
- Recherche par mots sans accents sur le nom, la marque, le groupe, la catégorie et les notes. Les résultats d’un groupe se déplient pendant la recherche.
- Graphique des douze derniers prix unitaires et conservation de l’historique complet.
- Totaux en centimes et décompte des quantités. Correction du doublon entre remise du groupe et économies individuelles.
- Validation des quantités, des montants et des nouveaux liens. Les groupes créés depuis une fiche restent provisoires jusqu’à l’enregistrement.
- Tri manuel à la souris, au clavier ou au toucher et restauration des catégories d’origine masquées.

### Interface

- Navigation responsive, filtres explicites, menus accessibles et prise en compte de la réduction des animations.
- Thèmes sombre, clair et système, visibilité du bilan mémorisée sur l’appareil.
- Raccourcis clavier, ordre de tabulation des fenêtres et retour du focus après fermeture.

### Fiabilité et fonctionnement hors ligne

- Connexion Google et association après confirmation du mot de passe, avec conservation de l’identifiant Firebase existant. Nom et photo du compte si disponibles.
- Confirmation avant envoi d’un inventaire local vers un compte Google sans sauvegarde. Aucun changement de projet Firebase ni de format de données.

- Validation avant import, confirmation du remplacement et copie de secours dans IndexedDB. Un échec de quota conserve aussi la copie précédente.
- Protection des modifications concurrentes entre onglets et appareils. Le choix d’annuler un conflit met la synchronisation en pause.
- Vérification de la révision avant envoi. Réconciliation après une réponse perdue et restauration depuis le cloud si la clé locale manque.
- Téléchargement et optimisation des images des composants et des groupes.
- Cache de l’application uniquement, rapports PNG et PDF multipage générés en local.
- Séparation des modules et tests sur données fictives. Lors d’une édition sans changement de place en ordre manuel, seules les cartes concernées sont actualisées.

## Version d’origine

La révision [180e0bc](https://github.com/MinaryPro/MiSetupTracker/commit/180e0bca20bbd0184b40ba29c7bca8bfe9903122) contenait le site dans un seul fichier HTML, avec sauvegarde locale, groupes, catégories, historique, import et export, et synchronisation Firebase par e-mail.
