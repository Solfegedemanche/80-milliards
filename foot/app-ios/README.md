# Couloir Gauche — application iOS (V1.2.1)

Application iPhone autonome construite avec **Capacitor 9**. Le jeu (moteur de simulation,
carrière, interface) est **le même code** que la version web (`foot/`). Ce dossier ne contient que
l'enveloppe native et les scripts qui copient le jeu dans l'application.

- Nom affiché : **Couloir Gauche** · identifiant (bundle ID) : `fr.couloirgauche.jeu` · version 1.2.1 (build 1)
- iPhone uniquement, **paysage** (gauche et droite), plein écran, barre d'état masquée
- iOS 16 minimum
- Tout est embarqué dans l'application : **jouable hors connexion**, aucune ressource distante

> **Important — état des tests.** Cette application n'a **pas** été lancée sur un vrai iPhone ni
> dans le simulateur iOS : le projet a été préparé sur une machine Linux, sans Mac ni Xcode.
> Le code Swift n'a donc pas été compilé ici. Ce qui a été vérifié l'a été dans Chromium, en
> émulant les écrans d'iPhone (tailles, zones de sécurité, agent WKWebView) et le pont natif
> Capacitor (voir « Ce qui a été testé » plus bas). La première compilation dans Xcode et le premier
> lancement sur l'iPhone restent à faire de votre côté.

---

## 1. Prérequis

| Élément | Version | Remarque |
|---|---|---|
| Mac | Apple Silicon ou Intel récent | Xcode ne fonctionne que sur macOS |
| macOS | celui exigé par votre version d'Xcode | |
| **Xcode** | **16 minimum** (Swift 6) ; la dernière version est conseillée | App Store du Mac, gratuit. Si votre iPhone a une version d'iOS plus récente que votre Xcode, Xcode peut refuser d'y installer l'application : mettez Xcode à jour. |
| **Node.js** | **24 ou plus** | exigé par Capacitor 9 (`node -v` pour vérifier) — https://nodejs.org |
| iPhone | iOS 16 ou plus | câble USB (ou Wi-Fi après un premier appairage) |
| Identifiant Apple | gratuit | suffit pour installer sur **votre** iPhone (voir §3) |
| Apple Developer Program | payant (99 USD / an) | **uniquement** pour TestFlight / App Store (§5). Rien n'a été souscrit. |

Pas de CocoaPods : le projet utilise Swift Package Manager (intégré à Xcode).

## 2. Préparer le projet (une fois, puis à chaque modification du jeu)

Dans le Terminal du Mac :

```bash
git clone https://github.com/Solfegedemanche/80-milliards.git
cd 80-milliards/foot/app-ios
npm install          # Capacitor et ses modules (dans app-ios/node_modules)
npm run sync         # copie le jeu dans www/, puis dans le projet iOS (cap sync ios)
npm run open         # ouvre ios/App/App.xcodeproj dans Xcode
```

`npm run sync` doit être relancé **à chaque fois que le jeu change** (fichiers de `foot/`), sinon
l'application contient l'ancienne version. Le script `scripts/build-web.mjs` :
copie `index.html`, les feuilles de style, `src/` et `icons/` (sans archives, docs ni tests), vérifie
que chaque `import` relatif existe et qu'**aucune** adresse distante (`http…`) n'est référencée.

## 3. Installer une première version sur votre iPhone (gratuit)

1. **Xcode › Réglages › Comptes** : « + » › Apple ID, connectez-vous. Une équipe « (Personal Team) » apparaît.
2. Dans Xcode, à gauche, cliquez le projet **App**, puis la cible **App** › onglet **Signing & Capabilities** :
   - cochez **Automatically manage signing** ;
   - **Team** : choisissez votre « Personal Team » ;
   - si Xcode signale que l'identifiant `fr.couloirgauche.jeu` est indisponible, remplacez-le par un
     identifiant à vous, par exemple `fr.couloirgauche.jeu.votrenom` (il doit être unique chez Apple).
3. **Sur l'iPhone** : branchez-le au Mac, déverrouillez-le, répondez « Se fier » à « Faire confiance à cet ordinateur ».
4. **Mode développeur** (iOS 16+) : Réglages › Confidentialité et sécurité › **Mode développeur** › activer,
   puis redémarrer et confirmer. (L'option n'apparaît qu'après avoir branché l'iPhone à Xcode une première fois.)
5. Dans la barre d'Xcode, choisissez votre iPhone comme destination, puis **▶ (Run)** ou ⌘R.
   La première compilation télécharge Capacitor via Swift Package Manager (quelques minutes).
6. Au premier lancement, iOS peut afficher « Développeur non approuvé » : Réglages › Général ›
   **VPN et gestion de l'appareil** › votre identifiant Apple › **Faire confiance**. Relancez l'application.

Limites du compte gratuit : la signature **expire au bout de 7 jours** (l'application ne s'ouvre plus :
rebranchez l'iPhone et relancez ⌘R depuis Xcode — les sauvegardes sont conservées), et 3 applications
de développement au maximum par appareil.

## 4. Sauvegardes et transfert de carrières

- Dans l'application, les carrières sont enregistrées **localement** (mémoire de la vue web, doublée
  par le stockage natif *Preferences* d'iOS) : elles survivent à la fermeture de l'application, au
  redémarrage du téléphone et aux mises à jour installées par-dessus. Supprimer l'application les efface.
- Safari et l'application ont des stockages **séparés** : les carrières jouées dans le navigateur
  n'apparaissent pas automatiquement dans l'application. Pour les transférer :
  1. dans Safari (80milliards.com/foot), accueil › tuile **Sauvegardes** › **Exporter** : un fichier
     `couloir-gauche-carrieres-AAAAMMJJ-HHMM.json` est téléchargé (dossier Téléchargements de Fichiers) ;
  2. dans l'application, accueil › **Sauvegardes** › **Importer** › choisissez ce fichier.
- Sens inverse : **Exporter** dans l'application enregistre le fichier dans *Fichiers › Sur mon iPhone ›
  Couloir Gauche* et ouvre la feuille de partage (AirDrop, Mail, Enregistrer…).
- L'import **n'écrase jamais** une carrière : une carrière identique déjà présente est ignorée ; une
  carrière différente portant le même identifiant est ajoutée comme copie. Un fichier invalide est refusé
  sans rien modifier. Le format est documenté dans `foot/src/career/transfer.js`.

## 5. Bêta TestFlight (nécessite l'abonnement payant — à décider par vous)

TestFlight exige l'**Apple Developer Program** (99 USD par an, environ 99 € TTC en France). **Aucune
inscription ni aucune publication n'a été faite.** Si vous décidez de vous inscrire :

1. Inscription sur developer.apple.com/programs (validation par Apple : de quelques heures à quelques jours).
2. **App Store Connect** (appstoreconnect.apple.com) › Apps › « + » › Nouvelle app : plateforme iOS, nom
   « Couloir Gauche » (s'il est déjà pris sur l'App Store, choisissez une variante), langue française,
   l'identifiant de l'étape 3.2, une référence (SKU) libre.
3. Dans Xcode : Team = votre équipe payante (et non plus « Personal Team »). Incrémentez
   **Build** (cible App › General › Identity) à chaque envoi ; **Version** reste 1.2.1.
4. Destination « Any iOS Device (arm64) », puis **Product › Archive**. L'Organizer s'ouvre :
   **Distribute App › App Store Connect › Upload**, en gardant la signature automatique.
5. Après traitement (10 à 30 min), le build apparaît dans l'onglet **TestFlight**. La question sur le
   chiffrement est déjà réglée dans `Info.plist` (`ITSAppUsesNonExemptEncryption = NO` : l'application
   n'utilise aucun chiffrement propre).
6. **Testeurs internes** (jusqu'à 100 membres de votre équipe App Store Connect) : disponibles tout de suite,
   sans examen. **Testeurs externes** (lien public ou adresses) : premier build soumis à l'examen bêta
   d'Apple, qui demande une description, une adresse de contact et une politique de confidentialité.
7. Les testeurs installent l'application **TestFlight** sur leur iPhone et acceptent l'invitation.
   Chaque build reste disponible 90 jours.

Confidentialité (à déclarer dans App Store Connect si vous allez plus loin) : l'application ne collecte
aucune donnée, n'a ni compte, ni publicité, ni statistiques, ni connexion réseau.

## 6. Ce qui change dans l'application par rapport au site

- Plein écran paysage, zones de sécurité respectées (encoche, Dynamic Island, barre d'accueil).
- Pas de message « Ajouter à l'écran d'accueil » ni d'écran « tournez votre téléphone ».
- Passage en arrière-plan : la partie est sauvegardée immédiatement et un match en cours se met en
  **pause** (le temps de décision ne s'écoule pas). Si iOS ferme l'application en arrière-plan,
  la carrière reprend au dernier point sauvegardé ; un match rapide en cours est perdu.
- Aucune nouvelle mécanique de jeu : moteur, carrière et notation sont identiques au web.

## 7. Fichiers

```
app-ios/
  package.json            dépendances Capacitor (versions figées) et scripts npm
  capacitor.config.json   nom, identifiant, couleur de fond, réglages WKWebView
  scripts/build-web.mjs   copie du jeu dans www/ + contrôles (imports, aucune URL distante)
  scripts/make-assets.py  génère l'icône (1024 px) et l'écran de lancement (Python + Pillow)
  scripts/audit-iphone.mjs  audit de mise en page sur 6 tailles d'iPhone (Chromium + Playwright)
  ios/App/                projet Xcode (Info.plist, icône, LaunchScreen, App.swift)
  www/                    (généré, ignoré par git)
```

Code partagé ajouté au jeu : `foot/src/platform/platform.js` (détection web / iOS, stockage
persistant, fichiers, arrière-plan) et `foot/src/career/transfer.js` (export / import de carrières).

## 8. Ce qui a été testé — et ce qui ne l'a pas été

Testé (sur Linux, sans matériel Apple) :
- `npx cap add ios` et `npx cap sync ios` : projet généré et synchronisé, `Info.plist` et
  `LaunchScreen.storyboard` valides (contrôle XML) ;
- tests automatiques `node --test tests/*.test.js` (dont `tests/app-ios.test.js` : export depuis le web
  puis import dans l'application et inversement, absence d'écrasement, fichiers invalides, stockage natif
  simulé restauré après effacement) ;
- `npm run audit` : parcours complet (accueil, création, carrière, saison, exercice, match, histoires)
  dans Chromium en émulant 6 iPhone en paysage — SE (667×375), 13 mini (812×375), 13/14 (844×390),
  15/16 (852×393), 16 Pro (874×402), Pro Max/Plus (932×430) — avec les zones de sécurité réelles de
  chaque modèle, l'agent WKWebView et un pont Capacitor simulé : 0 commande dans une zone de sécurité,
  0 débordement horizontal, 0 texte de tuile tronqué, 0 chevauchement, 0 libellé de navigation en double ;
  passage en arrière-plan simulé pendant une décision de match : pause, temps de décision figé.

**Non testé** : compilation Xcode, lancement dans le simulateur iOS, installation et jeu sur un vrai
iPhone, plugins natifs réels (Preferences, Filesystem, Share, App), feuille de partage, sélecteur de
fichiers d'iOS, comportement réel d'iOS en arrière-plan, rendu exact de WebKit (l'émulation utilise Chromium).
Merci de signaler tout écart constaté lors du premier essai sur l'iPhone.

Captures de l'audit (émulation Chromium, pas de vrais iPhone) : `foot/docs/captures-ios/`.

## 9. Pour lancer l'audit vous-même

```bash
cd 80-milliards && python3 -m http.server 8765 &        # sert le dépôt
cd foot/app-ios && npm run build
npm run audit -- http://127.0.0.1:8765/foot/app-ios/www/ /tmp/audit iphone-13   # ou sans appareil : les 6
```
