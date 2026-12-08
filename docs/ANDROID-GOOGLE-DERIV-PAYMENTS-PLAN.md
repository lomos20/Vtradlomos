# Plan Technique : Authentification Google Native Android & Sécurisation Deriv

## 1. Contexte & Objectifs
- **Authentification Google Native Android (Capacitor)** : Permettre aux utilisateurs Android de se connecter via le flux Google natif (intégré avec `@capacitor-community/google-auth` ou équivalent), tout en préservant le flux web actuel (`signInWithPopup`) sur les navigateurs desktop/mobile.
- **Sécurisation Deriv & Absence de Transactions** : Aucune transaction financière, dépôt, retrait ou ordre réel ne doit être exécuté ni stocké sur le client. Les identifiants/jetons Deriv ne doivent jamais être persistés en clair dans `localStorage` ou Firestore. L'authentification et l'identité des utilisateurs sont strictement vérifiées côté serveur via les sessions Firebase.

## 2. Configuration Requise dans la Console Firebase (Propriétaire)
Pour que l'authentification Google native fonctionne sur Android, le propriétaire de l'application doit effectuer manuellement les étapes suivantes dans la Console Firebase :
1. **Activer le fournisseur Google** dans la section Authentication > Sign-in method.
2. **Déclarer l'application Android** avec le nom de package `com.lomstrade.ai` (défini dans `capacitor.config.ts`).
3. **Enregistrer les empreintes SHA-1 et SHA-256** de la clé de signature (debug et release) dans les paramètres du projet Firebase.
4. **Télécharger le fichier `google-services.json`** et l'placer dans le répertoire natif Android (`android/app/google-services.json`).

## 3. Architecture Sécurisée Deriv (Sans Paiements)
- **Pas de stockage de jeton client** : Les jetons d'accès Deriv ne sont manipulés qu'en mémoire par le client WebSocket ou proxy sécurisé.
- **Vérification Serveur** : Tout appel API sensible est validé par un jeton d'authentification Firebase (Bearer Token) vérifié par le serveur Express.
- **Absence de flux de paiement** : Aucun module de transfert, dépôt, retrait ou Agent de Paiement n'est activé.
