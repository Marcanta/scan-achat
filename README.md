# Scan'achat

Petite application web (PWA) pour scanner ses articles en magasin avec l'appareil photo du téléphone et suivre le total du panier en euros.

## Fonctionnalités (étape 1)

- Scan des codes-barres EAN-13 / EAN-8 / UPC avec la caméra arrière (lampe si disponible).
- Nom du produit récupéré sur [Open Food Facts](https://fr.openfoodfacts.org) (modifiable).
- Prix saisi à la main, toujours modifiable ; le dernier prix noté pour chaque code est proposé la fois suivante.
- Quantités (+ / −), rescanner un article déjà présent ajoute une unité.
- Saisie manuelle d'un code-barres, et articles sans code (fruits, vrac…).
- Total en euros toujours visible ; articles sans prix signalés.
- Panier et mémoire des produits enregistrés sur le téléphone (localStorage), rien n'est envoyé à un serveur à part la recherche du code sur Open Food Facts.
- Annulation après suppression d'un article ou après « Vider le panier ».
- Fonctionne hors ligne une fois chargée (service worker), sauf la recherche des noms.

## Installation

Ce sont uniquement des fichiers statiques : copiez le dossier tel quel sur n'importe quel serveur web.

**La caméra exige HTTPS** (ou `localhost`). Le serveur doit servir les fichiers `.wasm` avec le type `application/wasm` (c'est le cas par défaut avec nginx, Caddy et Apache récents).

Test local sur l'ordinateur :

```sh
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

## Détails techniques

- JavaScript sans framework, aucune étape de build.
- Lecture des codes : API native `BarcodeDetector` quand elle existe (Chrome Android), sinon [barcode-detector](https://github.com/Sec-ant/barcode-detector) 3.2.5 + [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.8, embarqués dans `vendor/` (aucun CDN). Licences MIT dans `vendor/`.
- Pour régénérer `vendor/barcode-detector.js` :
  ```sh
  echo 'export { BarcodeDetector, prepareZXingModule } from "barcode-detector/ponyfill";' > entry.js
  npm i barcode-detector@3.2.5 esbuild
  npx esbuild entry.js --bundle --format=esm --minify --outfile=vendor/barcode-detector.js
  cp node_modules/zxing-wasm/dist/reader/zxing_reader.wasm vendor/
  ```
