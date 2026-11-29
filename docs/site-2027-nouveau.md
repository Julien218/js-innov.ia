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
