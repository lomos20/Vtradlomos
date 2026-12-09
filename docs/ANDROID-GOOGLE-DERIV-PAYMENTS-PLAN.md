# LomsTrade AI — Plan de développement Android, Google, Deriv et paiements

## Objectif

Préparer une version Android multi-appareils de LomsTrade AI dans laquelle chaque personne :
- crée sa session LomsTrade AI avec Google ;
- associe son propre compte Deriv ;
- autorise explicitement les permissions Deriv nécessaires ;
- consulte ses portefeuilles et son historique ;
- effectue, après confirmation explicite, les transferts pris en charge par Deriv ;
- accède aux moyens de dépôt externes effectivement proposés à son compte et à son pays.

Ce document est un plan technique. Il ne prétend pas que les opérations de paiement sont déjà implémentées ou approuvées par Deriv.

## État du dépôt constaté avant développement

- Firebase Auth et GoogleAuthProvider existent dans `src/services/firebase.ts`.
- `src/services/authSession.ts` utilise actuellement `signInWithPopup` pour Google : le flux doit être adapté et testé sur Android natif/Capacitor.
- `src/components/DerivSettingsModal.tsx` collecte un App ID et des jetons réels/démo.
- `src/services/derivWsClient.ts` contient un client Deriv WebSocket et des fonctions de trading.
- Le dépôt contient déjà des composants de trading automatisé. Les travaux de cette feuille de route ne doivent pas réécrire silencieusement les stratégies ni les comportements existants.
- Le serveur Express est distinct du bundle web Capacitor : les routes `/api/*` et le WebSocket `/ws` nécessitent un backend déployé, une URL HTTPS/WSS configurable et une authentification côté serveur.

## Architecture cible

### 1. Identité LomsTrade AI — Google

- Utiliser Firebase Authentication avec le fournisseur Google.
- Pour Android natif, intégrer le parcours Google recommandé pour Capacitor/Firebase (plugin natif maintenu), plutôt que dépendre exclusivement de `signInWithPopup`.
- Relier l'identité Firebase à un profil utilisateur Firestore.
- Vérifier les règles Firestore : un utilisateur ne peut lire/écrire que son propre profil et ses propres préférences.
- Conserver un parcours web compatible desktop sans casser le flux existant.
- Pré-requis opérateur : activer Google dans Firebase Authentication, déclarer le package Android `com.lomstrade.ai`, enregistrer les empreintes SHA-1/SHA-256 de signature et vérifier la configuration OAuth Google.

### 2. Connexion Deriv par utilisateur

- Privilégier OAuth 2.0 + PKCE avec redirection de retour contrôlée, plutôt que collecter et stocker des PAT dans le navigateur.
- Demander seulement les scopes indispensables au parcours choisi : `trade` pour les opérations de trading et `payment` pour les fonctions de portefeuille/paiement. N'ajouter aucun scope non justifié.
- Valider `state`, utiliser PKCE S256, protéger les jetons et gérer leur expiration/révocation.
- Lier l'identité Deriv au UID Firebase côté serveur ; ne jamais faire confiance à un UID fourni seul par le client.
- Si un mode PAT manuel est conservé pour compatibilité, l'afficher comme mode avancé, expliquer les permissions, éviter les scopes `admin` et ne jamais écrire les secrets dans Firestore en clair, les logs, les analytics ou le dépôt.
- Chaque utilisateur ne doit accéder qu'à ses propres comptes, soldes, positions et historiques.

### 3. Transferts internes Deriv

Intégrer progressivement les endpoints REST documentés :
- `GET /wallet/v1/wallets` : lister les portefeuilles autorisés ;
- `GET /wallet/v1/transactions/{wallet_type}` : historique ;
- `GET /wallet/v1/exchange-rate` : devis de conversion ;
- `POST /wallet/v1/transfers/validate` : prévisualisation et validation ;
- `POST /wallet/v1/transfers` et `POST /wallet/v1/transfers/exchange` : transferts entre wallets ;
- `POST /wallet/v1/transfers/platforms` : transferts entre wallet et compte de trading.

Séquence obligatoire côté interface : afficher source, destination, devise, montant, taux, frais et montant net estimé ; demander une confirmation explicite ; générer un `request_id` unique/idempotent ; soumettre une seule fois ; vérifier le résultat auprès de Deriv ; afficher un reçu et actualiser les soldes. Ne jamais déduire le succès d'un simple clic ou d'un timeout.

Les appels authentifiés doivent passer par le backend, qui conserve les jetons OAuth et applique une autorisation par utilisateur. Le client mobile ne doit pas embarquer de secret serveur.

### 4. Dépôts externes et retraits

- Afficher dans l'application les méthodes disponibles renvoyées par les parcours officiels Deriv pour l'utilisateur, sa région et sa devise.
- Pour un dépôt par carte, portefeuille électronique, crypto ou Mobile Money, utiliser le parcours officiel Deriv/Cashier lorsqu'il est disponible, avec retour à l'application et vérification serveur du statut.
- Ne pas collecter ni stocker les numéros de carte, codes PIN Mobile Money, OTP bancaires ou mots de passe de paiement.
- Les endpoints Payment Agent ne sont pas une API universelle de dépôt pour chaque utilisateur : le dépôt `POST /payment-agents/v1/transfer` est réservé à un agent de paiement authentifié. Ne pas l'appeler avec le jeton ordinaire d'un client.
- Les retraits par agent suivent un flux distinct avec code de vérification et agent admissible ; ne pas les présenter comme un retrait Mobile Money direct garanti.
- La disponibilité des méthodes et les limites doivent être vérifiées pour la RDC/Kinshasa et le compte concerné. Ne pas promettre M-Pesa, Airtel Money ou Orange Money avant confirmation effective dans Deriv.

### 5. Sécurité, conformité et contrôle utilisateur

- Consentement explicite avant toute transaction financière ou ordre de trading.
- Écran de confirmation avec montant, devise, frais, source et destination.
- Double protection contre les doubles soumissions : `request_id` idempotent et vérification d'état.
- Journal d'audit non modifiable côté client, sans secrets ni données de paiement sensibles.
- Limites, contrôles de risque, déconnexion/révocation et gestion des erreurs.
- Ne jamais garantir les gains. Les fonctions d'automatisation existantes doivent rester désactivables et clairement documentées.
- Faire valider les exigences légales, KYC/AML, conditions Deriv et règles de protection des données avant ouverture au public.

## Compatibilité Android

- Garder le package `com.lomstrade.ai` sauf décision explicite.
- Compiler avec une version de JDK conforme aux dépendances Android actuelles. Le dernier build observé échoue car le module Capacitor demande Java source 21 alors que le runner utilise JDK 17 ; tester le passage CI à JDK 21.
- Produire au minimum un APK universel (pas d'ABI filtrée) et, si nécessaire, des APK/AAB signés pour distribution.
- Tester sur émulateurs et appareils physiques : petites/grandes résolutions, versions Android prises en charge, architecture ARM64 et gestion du clavier, liens OAuth, reprise après redirection, réseau faible, mode sombre.
- L'APK n'est pas prêt à publier tant que backend HTTPS/WSS, configuration Firebase Android, OAuth Deriv, signature de release et tests réels ne sont pas validés.

## Ordre d'implémentation proposé

1. Stabiliser la compilation Android (JDK 21) et confirmer le backend distant.
2. Mettre en place le Google Sign-In natif et tester la session Firebase sur Android et web.
3. Mettre en place OAuth Deriv PKCE côté backend et l'association sécurisée par UID.
4. Implémenter lecture seule des wallets et transactions.
5. Implémenter devis + validation + transfert interne avec confirmation et idempotence.
6. Étudier le parcours de dépôt officiel Deriv pour la RDC et intégrer uniquement les moyens effectivement disponibles.
7. Tests de sécurité, tests multi-appareils, APK debug, puis AAB/APK release signé.

## Pré-requis à fournir/configurer par le propriétaire

- Accès administrateur au projet Firebase pour activer Google et enregistrer les empreintes de signature Android.
- App ID Deriv enregistré pour OAuth et URI de redirection HTTPS autorisée.
- Domaine/backend HTTPS et WSS de production, secrets OAuth stockés dans le gestionnaire de secrets serveur.
- Confirmation des méthodes de dépôt réellement activées pour un compte Deriv de la RDC.
- Clé de signature Android release conservée hors du dépôt et des logs.

## Critères d'acceptation

- Deux utilisateurs différents ne voient jamais les données ni les jetons l'un de l'autre.
- Google Sign-In fonctionne sur Android natif et sur le web.
- Une connexion Deriv est révocable et propre à l'utilisateur.
- Aucun jeton privé n'apparaît dans le bundle, les logs, Firestore en clair ou Git.
- Un transfert ne peut être exécuté qu'après validation et confirmation, avec un résultat vérifié.
- Les méthodes de dépôt affichées correspondent aux options réellement proposées au compte/pays.
- L'application se lance et ses fonctions backend marchent sur plusieurs appareils Android physiques.
