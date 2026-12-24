# PDFAudio

Application web qui affiche un PDF et le lit à voix haute. Elle traite chaque page selon son type :

- **PDF non aplati** : le texte est extrait directement, valeurs des champs de formulaire comprises.
- **PDF aplati** (scan, image, texte converti en tracés) : le texte est reconnu par OCR, en français et en anglais.

Le PDF et l'OCR restent sur l'appareil. Seule exception : une voix signalée « en ligne » envoie le texte lu à son fournisseur. Elle n'est utilisée que si vous la choisissez.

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
| `src/order.ts` | Ordre de lecture du texte extrait |
| `src/image.ts` | Nettoyage et redressement des scans |
| `src/layout.ts` | Rejet du bruit, séparation des colonnes |
| `src/content.ts` | Assemble le texte d'une page |
| `src/speech.ts`, `src/voices.ts` | Voix du navigateur et leur choix |
| `src/store.ts` | Cache OCR et reprise de lecture |

## Limites connues

- Écriture manuscrite non prise en charge ; tableaux scannés parfois lus dans le désordre.
- Cases à cocher des formulaires non lues ; en-têtes et pieds de page retirés seulement si le PDF contient du texte.
- Pas encore de fonctionnement hors ligne ni de recherche.
