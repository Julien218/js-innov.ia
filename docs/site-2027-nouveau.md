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

1. `POST /api/platform/functions/uploadElyneaFile` (corps brut, en-têtes `X-File-Name` et `X-Elynea-Consent: true`) : le serveur vérifie le type réel du fichier (JPG, PNG, WebP, GIF, HEIC, PDF) et le range **sur le serveur IONOS**, dans `ELYNEA_FILES_DIR/AAAA-MM/` (droits 600).
2. `submitElyneaRequest` ajoute à la demande transmise au cockpit la ligne `[Pièces jointes archivées]` avec, pour chaque fichier, un **lien de téléchargement signé** (`/api/elynea-files/...`), valable 180 jours.
3. Un lien modifié, expiré ou sans signature répond 404. Les fichiers sont supprimés automatiquement après 365 jours.

### Garder les fichiers entre deux mises en ligne
Le conteneur est recréé à chaque mise en ligne. L'image déclare un volume `/app/data`, que Docker Compose conserve lors des recréations. Pour plus de sûreté, et pour pouvoir sauvegarder les fichiers, montez un dossier du serveur dans le service du site, dans le fichier Compose d'IONOS :

```yaml
    volumes:
      - /srv/jsinnovia/elynea-fichiers:/app/data/elynea-fichiers
```

puis `mkdir -p /srv/jsinnovia/elynea-fichiers` et redémarrez le service.

### Réglages (facultatifs)
- `ELYNEA_FILES_DIR` : dossier de stockage (par défaut `/app/data/elynea-fichiers`, défini dans l'image)
- `PUBLIC_SITE_URL` : adresse utilisée dans les liens (par défaut `https://www.jsinnovia.com`)
- `ELYNEA_FILES_LINK_DAYS` : validité des liens, 180 jours par défaut
- `ELYNEA_FILES_RETENTION_DAYS` : conservation, 365 jours par défaut
- `ELYNEA_SITE_KEY` (déjà présente) signe les références et les liens : la changer invalide les liens existants.
- `ELYNEA_FILES_STORE=dropbox` + `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN` : ancienne option Dropbox, plus nécessaire.
