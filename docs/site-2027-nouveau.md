# Nouveau site JS-Innov.IA (2027)

Site statique (HTML, CSS, JS, sans framework), branché sur le serveur actuel du site (`server.mjs`, dépôt `Julien218/js-innov.ia`).

## Contenu
- `index.html` : accueil complet (bandeau offre, hero, 5 univers, Signelya, Elynea, réalisations, méthode, contact)
- `offres.html` : toutes les offres et tous les tarifs, générés depuis `src/config/offers.js`
- `accessibilite.html` : déclaration d'accessibilité (Acte européen sur l'accessibilité)
- `llms.txt` : résumé du site pour les assistants IA
- `assets/` : styles, scripts, polices hébergées sur le site, images optimisées en WebP

## Ce qui est branché
- **Elynea** appelle `POST /api/platform/functions/publicChat` puis `submitElyneaRequest` (avec consentement), exactement comme l'ancien chatbot.
- **Formulaire de contact** : `POST /api/platform/functions/receiveLead` avec la preuve de consentement (`privacyConsent`, version 2026-09-01).
- **Vidéos des réalisations** : lues depuis `/portfolio/videos/<id>.mp4`, déjà présentes dans `public/portfolio/videos`.
- Si l'API ne répond pas, Elynea répond avec les vraies offres (fichier `assets/js/offres-data.js`) et propose WhatsApp.

## Mise en ligne conseillée (sans casser l'ancien site)
1. Copier tout le dossier dans `public/nouveau/` du dépôt `js-innov.ia`.
2. Déployer : le site est visible sur `https://jsinnovia.com/nouveau/`, avec l'API sur le même domaine.
3. Tester Elynea, le formulaire et les vidéos.
4. Quand tout est validé, faire de ce site la page d'accueil (remplacer la route `/`).

Pour changer une adresse : `window.JSI_CONFIG = { api: '…', videoBase: '…' }` avant `site.js`.

## À faire
- Ajouter des sous-titres (.vtt) aux 8 vidéos de réalisations (exigé pour l'accessibilité).
- Remettre le symbole ® uniquement après l'enregistrement de la marque.
- Après chaque changement de prix dans `offers.js`, régénérer `offres-data.js` et `offres.html`.

## Pièces jointes envoyées à Elynea
Le visiteur peut joindre jusqu'à 3 photos ou PDF (10 Mo chacun) à sa demande. Les fichiers ne partent qu'au moment où il transmet sa demande, après avoir coché le consentement.

1. `POST /api/platform/functions/uploadElyneaFile` (corps brut, en-têtes `X-File-Name` et `X-Elynea-Consent: true`) : le serveur vérifie le type réel du fichier (JPG, PNG, WebP, GIF, HEIC, PDF), le range dans Dropbox et rend une référence signée valable 24 h.
2. `submitElyneaRequest` reçoit `attachments: [références]`, vérifie chaque signature et ajoute à la demande transmise au cockpit la ligne `[Pièces jointes archivées]` avec le nom et le chemin Dropbox de chaque fichier (même convention que le chat du cockpit).

Variables à ajouter au conteneur du site (les mêmes identifiants Dropbox que le cockpit conviennent) :
- `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN`
- `ELYNEA_FILES_DROPBOX_PATH` (facultatif, par défaut `/Js-Innov.IA/Elynea/Pieces-jointes`)
- `ELYNEA_SITE_KEY` (déjà présente) sert aussi à signer les références.

Sans ces variables, l'envoi répond 503 et Elynea propose WhatsApp à la place.
