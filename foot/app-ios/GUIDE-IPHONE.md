# Couloir Gauche sur votre iPhone, sans Mac — guide pas à pas

Ce guide est fait pour être suivi **uniquement depuis un iPhone** (Safari et quelques applications
gratuites). Aucun ordinateur n'est nécessaire. Prévoyez 1 h la première fois, puis 2 minutes pour
chaque nouvelle version.

**Comment ça marche.** Le code du jeu est sur GitHub. Quand vous appuyez sur un bouton dans GitHub,
un Mac loué par GitHub (gratuit pour ce dépôt public) compile l'application, la signe avec votre
compte Apple et l'envoie sur **TestFlight**, l'application d'Apple qui installe les versions de test
sur votre iPhone. Rien n'est publié sur l'App Store : les versions envoyées sont marquées
« test interne uniquement ».

| Étape | Coût | Qui | Durée |
|---|---|---|---|
| 1. Compte Apple Developer | **99 USD / an (≈ 99 € TTC)** — à décider par vous | vous | 15 min + validation Apple (quelques heures à 2 jours) |
| 2. Clé d'accès App Store Connect | gratuit | vous | 10 min |
| 3. Secrets dans GitHub | gratuit | vous | 10 min |
| 4. Vérification du compte (bouton GitHub) | gratuit | vous | 3 min |
| 5. Fiche de l'app dans App Store Connect | gratuit | vous | 5 min |
| 6. Compilation TestFlight (bouton GitHub) | gratuit | vous | 2 min + 30 min d’attente |
| 7. Installation via TestFlight | gratuit | vous | 5 min |

> Tant que l'étape 1 n'est pas faite, on peut déjà compiler et tester l'application **sans compte
> Apple** (mode « verification », étape 4 bis) : c'est ce qui a été fait pour le bilan. Mais pour
> l'**installer** sur un iPhone sans Mac, Apple impose le compte payant (TestFlight).

À préparer : votre identifiant Apple (avec la validation en deux étapes activée, c'est le cas par
défaut), une pièce d'identité, une carte bancaire (étape 1 seulement), et votre compte GitHub
(celui qui possède le dépôt `80-milliards`).

**Astuce Safari** : les pages GitHub et Apple sont plus complètes en version ordinateur. Dans Safari,
touchez **aA** à gauche de l'adresse › **Demander le site pour ordinateur**.

---

## 1. Créer le compte Apple Developer (payant — à faire seulement si vous êtes d'accord)

1. Ouvrez l'**App Store**, cherchez **Apple Developer** (éditeur : Apple) et installez-la.
2. Ouvrez-la › onglet **Compte** › **Se connecter** avec votre identifiant Apple habituel.
3. Touchez **Inscription** (Enroll now) › lisez et acceptez les conditions.
4. Choisissez **Individuel** (pas « Organisation »). Le nom affiché comme « développeur » dans
   TestFlight sera votre nom légal.
5. Vérifiez vos coordonnées, puis votre identité si l'app le demande (photo de pièce d'identité).
6. **Paiement** : 99 USD par an (affiché en euros), par achat intégré, renouvelé automatiquement chaque
   année. Pour arrêter plus tard : Réglages › votre nom › Abonnements › Apple Developer › Annuler.
7. Attendez l'e-mail « Welcome to the Apple Developer Program » (de quelques heures à 2 jours).

Noter votre **Team ID** : app Apple Developer › Compte › **Abonnement** (Membership) › « ID d'équipe »
(10 caractères, par exemple `AB12CD34EF`).

## 2. Créer la clé d'accès App Store Connect

Cette clé permet au Mac de GitHub d'agir pour vous (signature, envoi TestFlight). Elle se crée une seule fois.

1. Safari › **appstoreconnect.apple.com** (version ordinateur), connectez-vous.
   Si un bandeau demande d'accepter un contrat (« Agreement »), acceptez-le.
2. **Utilisateurs et accès** › onglet **Intégrations** › **API App Store Connect** (« Team Keys »).
   La première fois : **Demander l'accès** (Request Access), cochez, envoyez — l'accès est immédiat
   pour le titulaire du compte.
3. Touchez **+** (Générer une clé API) :
   - Nom : `GitHub Couloir Gauche`
   - Accès : **Admin** (nécessaire pour la signature automatique d'Apple)
   - **Générer**.
4. Notez deux valeurs affichées sur cette page :
   - **ID de l'émetteur** (Issuer ID), au-dessus du tableau, de la forme `69a6de7e-….-….`
   - **ID de la clé** (Key ID), dans la ligne de la clé, 10 caractères.
5. Touchez **Télécharger la clé API**. **Une seule fois possible** : le fichier `AuthKey_XXXXXXXXXX.p8`
   arrive dans l'app **Fichiers** › Téléchargements.
6. Pour copier son contenu : dans **Fichiers**, appui long sur le fichier › **Renommer** › remplacez
   `.p8` par `.txt` › **Utiliser « .txt »**. Touchez le fichier : le texte s'affiche
   (`-----BEGIN PRIVATE KEY-----` … `-----END PRIVATE KEY-----`). Appui long › **Tout sélectionner** ›
   **Copier**. Gardez-le pour l'étape 3.

Cette clé est un mot de passe : ne l'envoyez à personne, ne la collez nulle part ailleurs que dans
GitHub (étape 3). Après l'étape 3, vous pouvez supprimer le fichier de votre iPhone. Si elle est perdue
ou exposée : App Store Connect › Intégrations › **Révoquer**, puis recommencer l'étape 2.

## 3. Ranger les secrets dans GitHub

Les secrets sont chiffrés par GitHub : personne ne peut les relire, pas même vous ; seules les
compilations « compte » et « testflight » peuvent les utiliser. Ils ne sont **jamais** dans le code.

1. Safari › **github.com/Solfegedemanche/80-milliards** (version ordinateur), connecté à votre compte.
2. **Settings** (Paramètres du dépôt) › menu de gauche **Environments**.
3. Touchez **apple** s'il est déjà dans la liste (il a été créé par un premier essai). Sinon :
   **New environment** › nom `apple` (exactement, en minuscules) › **Configure environment**.
4. Recommandé : **Deployment branches and tags** › **Selected branches and tags** › **Add** › `main`.
   (Seule la branche principale pourra utiliser vos clés Apple.)
5. Dans **Environment secrets**, touchez **Add environment secret** quatre fois :

| Name (exactement) | Value |
|---|---|
| `ASC_KEY_ID` | l'ID de la clé (étape 2.4) |
| `ASC_ISSUER_ID` | l'ID de l'émetteur (étape 2.4) |
| `ASC_PRIVATE_KEY` | tout le texte copié à l'étape 2.6, lignes BEGIN et END comprises |
| `APPLE_TEAM_ID` | le Team ID (étape 1) |

Rien d'autre à créer : pas de certificat ni de profil à fabriquer, Apple les gère lui-même
(« signature dans le nuage ») grâce à la clé Admin.

## 4. Lancer une compilation (tous les modes)

1. Safari › **github.com/Solfegedemanche/80-milliards** › onglet **Actions**.
2. À gauche : **iOS – Couloir Gauche**.
3. À droite : **Run workflow** › Branch : `main` › **Type de compilation** › **Run workflow** (vert).
4. La ligne apparaît (rond jaune = en cours). Touchez-la pour suivre ; à la fin : ✅ réussi ou ❌ échec.
   En bas de la page de résultat, le **résumé** explique ce qui a été vérifié ou ce qui manque.

Les trois modes :
- **verification** : compile sans signature et lance le jeu dans un iPhone virtuel. Ne demande aucun
  compte Apple. (≈ 10 min)
- **compte** : vérifie vos secrets et enregistre l'identifiant de l'application chez Apple. (≈ 2 min)
- **testflight** : compile, signe et envoie une version sur TestFlight. (≈ 15 min, puis 10 à 30 min de
  traitement chez Apple)

**Maintenant : lancez le mode `compte`.** Le résumé doit afficher « Clé API acceptée » et
« Identifiant fr.couloirgauche.jeu enregistré » (ou « présent »), puis signaler qu'il manque la fiche
de l'app : c'est l'étape 5. Messages d'erreur fréquents :
- *Secrets manquants* : un nom mal écrit à l'étape 3, ou environnement non nommé `apple`.
- *Clé refusée (401)* : ID de clé, ID d'émetteur ou texte de la clé incomplet.
- *Accès refusé (403)* : la clé n'a pas le rôle Admin (recréez-la, étape 2.3).
- *Identifiant déjà pris* : quelqu'un utilise déjà `fr.couloirgauche.jeu`. Dans GitHub › Settings ›
  Secrets and variables › Actions › onglet **Variables** › **New repository variable** :
  nom `IOS_BUNDLE_ID`, valeur par exemple `fr.couloirgauche.jeu.votreprenom`, puis relancez `compte`.

## 5. Créer la fiche de l'application dans App Store Connect

1. Safari › **appstoreconnect.apple.com** › **Apps** › **+** › **Nouvelle app**.
2. Remplissez :
   - Plateformes : **iOS**
   - Nom : `Couloir Gauche` (s'il est refusé car déjà pris sur l'App Store : `Couloir Gauche Foot`,
     par exemple — le nom sous l'icône de votre iPhone restera « Couloir Gauche »)
   - Langue principale : **Français**
   - Identifiant de lot (Bundle ID) : choisissez **fr.couloirgauche.jeu** dans la liste
     (il y apparaît après l'étape 4)
   - UGS (SKU) : `couloir-gauche`
   - Accès utilisateur : **Accès complet**
3. **Créer**. Vous n'avez **rien d'autre** à remplir (captures, description, prix… ne servent que
   pour l'App Store, qui n'est pas utilisé).

Relancez le mode **compte** : le résumé doit afficher « App … trouvée ».

## 6. Compiler et envoyer sur TestFlight

1. GitHub › Actions › iOS – Couloir Gauche › Run workflow › Branch `main` › **testflight** › Run.
2. Attendez le ✅ (≈ 15 min). Le résumé indique la version et le **numéro de build** (il augmente
   tout seul à chaque compilation).
3. Apple traite ensuite la version (10 à 30 min) et vous envoie un e-mail
   « … has completed processing ».

## 7. Installer le jeu via TestFlight

À faire une seule fois :
1. Safari › appstoreconnect.apple.com › **Apps** › Couloir Gauche › onglet **TestFlight**.
2. À gauche, **Test interne** › **+** › nom du groupe : `Moi` › **Créer**.
   Cochez **Activer la distribution automatique** si proposé.
3. Dans le groupe : **Testeurs** › **+** › cochez votre nom › **Ajouter**.
4. Dans le groupe : **Builds** › **+** › choisissez la dernière version si elle n'y est pas déjà.

Sur l'iPhone :
5. App Store › installez **TestFlight** (éditeur : Apple), ouvrez-la avec le même identifiant Apple.
6. **Couloir Gauche** apparaît (sinon, ouvrez l'e-mail d'invitation « You're invited to test » et
   touchez **View in TestFlight**). Touchez **Installer**, puis **Ouvrir**.

L'icône a un petit point orange : c'est normal pour une version TestFlight.

## 8. Recevoir les versions suivantes, sans ordinateur

À chaque nouvelle version du jeu (préparée dans le dépôt GitHub, par exemple par Claude) :
1. GitHub › Actions › iOS – Couloir Gauche › Run workflow › `main` › **testflight** › Run.
2. ≈ 30 min plus tard, TestFlight affiche **Mettre à jour** (ou se met à jour seul si l'option est
   activée dans TestFlight › Couloir Gauche › Mises à jour automatiques).

**Vos carrières sont conservées** lors des mises à jour TestFlight (même identifiant d'application).
Elles ne sont effacées que si vous supprimez l'application. Par prudence, avant une mise à jour
importante : accueil du jeu › **Sauvegardes** › **Exporter** (le fichier va dans Fichiers ›
Sur mon iPhone › Couloir Gauche).

Bon à savoir :
- Une version TestFlight **expire après 90 jours** : relancez simplement une compilation testflight.
- Pour récupérer les carrières jouées dans Safari (80milliards.com/foot) : dans Safari, accueil ›
  Sauvegardes › **Exporter** ; puis dans l'application, Sauvegardes › **Importer** › Téléchargements.
- Pour vérifier une version sans l'envoyer : mode **verification** (aucun compte requis).

## Sécurité et coûts — récapitulatif

- Seul coût : l'abonnement Apple Developer, **si vous le décidez** (étape 1). Rien n'a été souscrit.
- GitHub Actions : gratuit pour ce dépôt **public**, Mac compris. Si le dépôt devenait privé, les
  minutes Mac seraient décomptées du quota gratuit du compte GitHub ; sans moyen de paiement
  enregistré, GitHub bloque les compilations au-delà du quota au lieu de facturer.
- Les clés Apple ne sont que dans l'environnement GitHub `apple` ; elles ne sont jamais écrites dans
  le dépôt ni affichées dans les journaux. Le mode « verification » n'y a pas accès.
- Aucun envoi sur l'App Store : les versions sont marquées « test interne uniquement » et ne
  peuvent pas être soumises à la vente ou au téléchargement public.
