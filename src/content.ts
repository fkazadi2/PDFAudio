import type { Turn } from './image'
import { ocr } from './ocr'
import { extractNative, pageStats, renderForOcr, type PDFDocumentProxy } from './pdf'
import { loadOcr, saveOcr } from './store'
import { buildSentences, countLetters, detectLang, isUnreadable, needsOcr, type Lang, type Line, type Sentence } from './text'

export type Mode = 'auto' | 'ocr' | 'native'
export interface PageContent {
  sentences: Sentence[]
  source: 'native' | 'ocr'
  hasNative: boolean
  turn: Turn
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
  let turn: Turn = 0

  if (mode === 'ocr' || (mode === 'auto' && needsOcr(await pageStats(page, native)))) {
    const key = `${docId}:${pageNo}`
    let recognized = await loadOcr(key)
    if (!recognized) {
      onProgress(0)
      recognized = await ocr(() => renderForOcr(page), onProgress)
      await saveOcr(key, recognized)
    }
    // Page de titre courte : l'OCR a pu être lancé à tort, on garde le texte le plus complet.
    // Texte d'origine illisible : l'OCR l'emporte dès qu'il a lu l'essentiel de la page.
    const unreadable = isUnreadable(native.map((l) => l.text).join('\n'))
    const needed = letters(native) * (unreadable ? 0.5 : 1)
    if (mode === 'ocr' || letters(recognized.lines) > needed) {
      lines = recognized.lines
      turn = recognized.turn
      source = 'ocr'
    }
  }
  const sentences = buildSentences(lines)
  return {
    sentences,
    source,
    turn,
    hasNative: native.length > 0,
    lang: detectLang(sentences.map((s) => s.text).join(' ')),
  }
}
