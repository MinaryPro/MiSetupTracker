# Activer Google pour MiSetupTracker

Le site conserve la configuration Firebase propre à chaque appareil. Il n’embarque aucune configuration de MiWatchList. La connexion par e-mail reste disponible. L’association se fait depuis l’application, une fois la nouvelle version accessible.

## Avant la mise en ligne

1. Dans MiSetupTracker, exporte le JSON depuis l’appareil qui possède la version la plus à jour. Garde ce fichier hors du dépôt. Repère l’adresse e-mail du compte actuel.
2. Ouvre la [console Firebase](https://console.firebase.google.com/) et sélectionne **le projet qui héberge déjà MiSetupTracker**. Vérifie que l’URL de Realtime Database correspond à celle utilisée par l’application. La base contient le chemin `users/<uid>/setupTracker`.
3. Dans **Authentication → Utilisateurs**, repère le compte existant et relève son UID pour le contrôle final. Conserve cet utilisateur et laisse **E-mail/Mot de passe** actif.
4. Dans **Authentication → Mode de connexion** (*Sign-in method*), choisis **Ajouter un fournisseur → Google** si nécessaire. Active le fournisseur, choisis l’adresse e-mail d’assistance si demandée et enregistre. [Instructions Firebase pour Google](https://firebase.google.com/docs/auth/web/google-signin).
5. Dans **Authentication → Paramètres → Domaines autorisés**, vérifie la présence de `minarypro.github.io` pour GitHub Pages. Ajoute-le s’il manque, sans protocole, barre oblique ni nom du dépôt. Si tu utilises un domaine personnalisé, ajoute le nom d’hôte réellement utilisé. [Gestion des domaines autorisés](https://firebase.google.com/docs/auth/faq-and-troubleshooting).
6. Dans **Paramètres du projet → Général → Vos applications**, repère la configuration de l’application Web. Si ce projet n’a pas d’application Web, tu peux y enregistrer une application Web sans changer l’hébergement du site. Note les champs suivants pour un nouvel appareil. [Configuration Web Firebase](https://firebase.google.com/docs/web/setup).

| Champ de MiSetupTracker | Valeur Firebase |
| --- | --- |
| URL de la Realtime Database | `databaseURL` ou l’adresse affichée dans Realtime Database |
| Clé API Web du projet Firebase | `apiKey` |
| ID du projet Firebase pour Google | `projectId`, à vérifier même si l’application le suggère |

L’ID de projet diffère du numéro de projet et de l’ID de l’application. L’application utilise le domaine d’authentification standard `<projectId>.firebaseapp.com`. Elle ne demande aucun secret OAuth, fichier de compte de service ni clé privée. Les règles et le format de la base existante restent inchangés.

## Premier accès depuis le site mis à jour

1. Ouvre **Réglages → Sauvegarde cloud**. Si tu es déjà connecté par e-mail, reste dans cette session. Sinon, saisis la configuration existante et utilise d’abord **Se connecter** avec ton e-mail et ton mot de passe habituels.
2. Vérifie le contenu et le bilan de l’inventaire. Si le compte est vide alors que tu attends des fiches, suspends toute opération et vérifie le projet et l’adresse du compte.
3. Choisis **Associer Google**, vérifie l’ID du projet et confirme ton mot de passe MiSetupTracker. Choisis ensuite **Choisir mon compte Google** dans les deux minutes. Le mot de passe Google se saisit uniquement dans la fenêtre Google.
4. Vérifie la mention **Google associé** et, dans Firebase, que le compte a gardé son UID. L’association ajoute un fournisseur de connexion au même compte. [Documentation sur l’association](https://firebase.google.com/docs/auth/web/account-linking).
5. Sur un autre appareil, renseigne le même projet si nécessaire et utilise **Continuer avec Google**. Vérifie les groupes, le nombre de composants et les montants avant toute modification.

## En cas de difficulté

- **Fenêtre bloquée** — ouvre le site HTTPS dans Safari ou Chrome et autorise la fenêtre de connexion du site. Une copie ouverte depuis un fichier local ne peut pas lancer ce parcours.
- **Compte Google déjà associé à un autre compte** — les inventaires ne sont pas fusionnés. Reviens au compte par e-mail d’origine. Ne supprime aucun utilisateur.
- **Deux versions de ton setup** — choisis **Annuler et suspendre** tant que tu ne sais pas quelle copie conserver. Un nouveau compte vide demande aussi ton accord avant d’envoyer un inventaire local existant.
- **Google indisponible** — vérifie la connexion Internet, le fournisseur, le domaine autorisé et les trois paramètres Web du même projet. Le mode local et la connexion e-mail restent indépendants de la disponibilité du module Google.

## Synchronisation du profil depuis la 2.2.1

Le nom et la photo personnalisés utilisent le chemin privé `users/<uid>/setupTrackerProfile`. Si tes règles donnent déjà à chaque utilisateur les droits de lecture et d’écriture sur son propre nœud `users/<uid>`, aucune modification n’est nécessaire. Si les droits visent uniquement le nœud `setupTracker`, ajoute une autorisation distincte pour `setupTrackerProfile`, sur la même condition de propriétaire `auth != null && auth.uid === $uid`, sans élargir les autres droits. Vérifie que le profil d’un autre compte est inaccessible. En cas de refus, l’inventaire continue d’utiliser son chemin habituel.
