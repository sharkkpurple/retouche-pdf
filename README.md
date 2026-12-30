# Retouche PDF

Éditeur de PDF dans le navigateur. Aucun serveur : le fichier ouvert reste sur l'appareil.

## Commandes

- `npm install`, puis `npm run build` : crée le site dans `dist/`.
- `npm run preview` : sert `dist/` sur http://127.0.0.1:4173/.
- `node tests/e2e.cjs [filtre]` : test utilisateur complet (Playwright, pdftotext et pdfinfo requis).
- `node tests/singe.cjs [graine] [secondes]` : actions au hasard.
- `node tests/securite.cjs [tours]` : réseau, stockage, PDF piégés, données résiduelles.

## Hébergement

`dist/` est un site statique à chemins relatifs : il se dépose tel quel sur n'importe quel hébergeur, à la racine ou dans un sous-dossier.

## Fonctionnement

- `src/engine.js` : moteur MuPDF, dans un worker (rendu, texte, retraits réels, champs, compression, chiffrement).
- `src/detect.js` : cases à cocher et lignes à remplir, repérées sur l'image de la page.
- `src/draw.js` : dessin des éléments ajoutés dans le PDF.
- `src/store.js`, `src/actions.js` : état, annulation, actions.

## Licence

AGPL-3.0, comme MuPDF. Le site publie son code source (`source.zip`) et les licences (`licences.txt`).
