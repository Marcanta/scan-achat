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

## Installation avec Docker + SWAG

L'image est un simple nginx qui sert les fichiers statiques sur le port 80.

1. Sur le serveur, récupérer le code et construire l'image :
   ```sh
   git clone https://github.com/Marcanta/scan-achat.git
   cd scan-achat
   ```
2. Dans `docker-compose.yml`, remplacer `swag_default` par le réseau Docker de votre conteneur SWAG
   (`docker inspect swag --format '{{json .NetworkSettings.Networks}}'`).
3. Lancer :
   ```sh
   docker compose up -d --build
   ```
4. Copier `swag/scan-achat.subdomain.conf` dans `swag/config/nginx/proxy-confs/`.
5. Ajouter `scan-achat` à la variable `SUBDOMAINS` de SWAG (inutile avec un certificat wildcard),
   créer l'entrée DNS `scan-achat.votre-domaine`, puis redémarrer SWAG : `docker restart swag`.
6. Ouvrir `https://scan-achat.votre-domaine` sur le téléphone.

Mise à jour : `git pull && docker compose up -d --build`.

Sans docker compose :
```sh
docker build -t scan-achat .
docker run -d --name scan-achat --network swag_default --restart unless-stopped scan-achat
```

**La caméra exige HTTPS** : c'est SWAG qui s'en charge. Pour tester en local sans HTTPS : `docker run --rm -p 8080:80 scan-achat` puis `http://localhost:8080` (la caméra fonctionne sur `localhost`).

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
