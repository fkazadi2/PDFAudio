// Héberge avec l'app les fichiers de PDF.js et de Tesseract : aucun appel à un CDN.
import { cpSync, mkdirSync, rmSync } from 'node:fs'

const out = 'public/vendor'
rmSync(out, { recursive: true, force: true })
mkdirSync(`${out}/tesseract/lang`, { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
  cpSync(`node_modules/pdfjs-dist/${dir}`, `${out}/pdfjs/${dir}`, { recursive: true })
cpSync('node_modules/tesseract.js/dist/worker.min.js', `${out}/tesseract/worker.min.js`)
for (const variant of ['', '-simd', '-relaxedsimd']) {
  const file = `tesseract-core${variant}-lstm.wasm.js`
  cpSync(`node_modules/tesseract.js-core/${file}`, `${out}/tesseract/${file}`)
}
for (const lang of ['fra', 'eng'])
  cpSync(
    `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`,
    `${out}/tesseract/lang/${lang}.traineddata.gz`,
  )
