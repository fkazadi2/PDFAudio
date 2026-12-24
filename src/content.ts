import type { Turn } from './image'
import { ocr } from './ocr'
import { extractNative, pageStats, renderForOcr, type PDFDocumentProxy } from './pdf'
import { loadOcr, saveOcr } from './store'
import { buildSentences, countLetters, detectLang, dropRepeatedMargins, hasSpelledRun, isUnreadable, needsOcr, type Lang, type Line, type Sentence } from './text'

export type Mode = 'auto' | 'ocr' | 'native'
export interface PageContent {
  sentences: Sentence[]
  source: 'native' | 'ocr'
  hasNative: boolean
  turn: Turn
  lang: Lang
}

const letters = (lines: Line[]) => countLetters(lines.map((l) => l.text).join(''))

/** Remplace les seules lignes épelées par leur lecture OCR ; le reste du texte d'origine est meilleur. */
function patchSpelled(native: Line[], recognized: Line[]): Line[] {
  return native.map((line) => {
    if (!hasSpelledRun(line.text)) return line
    const { x, y, w, h } = line.box
    const text = recognized
      .filter(({ box }) => {
        const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
        return cx > x && cx < x + w && cy > y && cy < y + h
      })
      .map((l) => l.text)
      .join(' ')
    return text ? { ...line, text } : line
  })
}

export async function readPage(
  pdf: PDFDocumentProxy,
  docId: string,
  pageNo: number,
  mode: Mode,
  onProgress: (progress: number) => void,
): Promise<PageContent> {
  const page = await pdf.getPage(pageNo)
  const near = [pageNo - 1, pageNo + 1].filter((n) => n >= 1 && n <= pdf.numPages)
  const native = dropRepeatedMargins(
    await extractNative(page),
    await Promise.all(near.map(async (n) => extractNative(await pdf.getPage(n)))),
  )
  let lines = native
  let source: PageContent['source'] = 'native'
  let turn: Turn = 0

  const spelled = native.some((l) => hasSpelledRun(l.text))
  if (mode === 'ocr' || (mode === 'auto' && (spelled || needsOcr(await pageStats(page, native))))) {
    const key = `${docId}:${pageNo}`
    let recognized = await loadOcr(key)
    if (!recognized) {
      onProgress(0)
      recognized = await ocr(() => renderForOcr(page), onProgress)
      await saveOcr(key, recognized)
    }
    // Texte d'origine illisible : l'OCR l'emporte dès qu'il a lu l'essentiel de la page.
    // Texte lisible : il est plus fiable, l'OCR doit donc apporter nettement plus (scan avec tampon).
    const unreadable = isUnreadable(native.map((l) => l.text).join('\n'))
    const needed = letters(native) * (unreadable ? 0.5 : 2)
    if (mode === 'ocr' || letters(recognized.lines) > needed) {
      lines = recognized.lines
      turn = recognized.turn
      source = 'ocr'
    } else if (recognized.turn === 0) lines = patchSpelled(native, recognized.lines)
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
