# PDFAudio

Application web qui affiche un PDF et le lit à voix haute. Elle traite chaque page selon son type :

- **PDF non aplati** : le texte est extrait directement, valeurs des champs de formulaire comprises.
- **PDF aplati** (scan, image, texte converti en tracés) : le texte est reconnu par OCR, en français et en anglais.

Le PDF et l'OCR restent sur l'appareil. Seule exception : une voix signalée « en ligne » envoie le texte lu à son fournisseur.

## Utilisation

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # tests unitaires
npm run test:e2e   # test complet dans Chromium (nécessite Playwright, installé à part)
```

`npm run build` produit un site statique dans `dist/`, à héberger en HTTPS.

## Organisation

| Fichier | Rôle |
|---|---|
| `src/text.ts` | Choix extraction/OCR, découpage en phrases |
| `src/pdf.ts` | Ouverture, extraction et rendu avec PDF.js |
| `src/ocr.ts` | OCR avec Tesseract.js |
| `src/content.ts` | Assemble le texte d'une page |
| `src/speech.ts` | Voix du navigateur |
| `src/store.ts` | Cache OCR et reprise de lecture |

## Limites connues

- Pages scannées tournées à 90° et écriture manuscrite non prises en charge.
- Cases à cocher des formulaires non lues ; en-têtes et numéros de page lus comme le reste.
- Pas encore de fonctionnement hors ligne ni de recherche.
