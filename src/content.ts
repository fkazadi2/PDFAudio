import { ocr } from './ocr'
import { extractNative, pageStats, renderForOcr, type PDFDocumentProxy } from './pdf'
import { loadOcr, saveOcr } from './store'
import { buildSentences, countLetters, detectLang, needsOcr, type Lang, type Line, type Sentence } from './text'

export type Mode = 'auto' | 'ocr' | 'native'
export interface PageContent {
  sentences: Sentence[]
  source: 'native' | 'ocr'
  hasNative: boolean
  lang: Lang
}

const letters = (lines: Line[]) => countLetters(lines.map((l) => l.text).join(''))

export async function readPage(
  pdf: PDFDocumentProxy,
  docId: string,
  pageNo: number,
  mode: Mode,
  onProgress: (progress: number) => void,
): Promise<PageContent> {
  const page = await pdf.getPage(pageNo)
  const native = await extractNative(page)
  let lines = native
  let source: PageContent['source'] = 'native'

  if (mode === 'ocr' || (mode === 'auto' && needsOcr(await pageStats(page, native)))) {
    const key = `${docId}:${pageNo}`
    let recognized = await loadOcr(key)
    if (!recognized) {
      onProgress(0)
      recognized = await ocr(() => renderForOcr(page), onProgress)
      await saveOcr(key, recognized)
    }
    // Une page de titre courte peut déclencher l'OCR à tort : on garde le texte le plus complet.
    if (mode === 'ocr' || letters(recognized) > letters(native)) {
      lines = recognized
      source = 'ocr'
    }
  }
  const sentences = buildSentences(lines)
  return {
    sentences,
    source,
    hasNative: native.length > 0,
    lang: detectLang(sentences.map((s) => s.text).join(' ')),
  }
}
