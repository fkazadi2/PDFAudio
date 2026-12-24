import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { isLabelOf, readingOrder, sameRow } from './order'
import { countLetters, decodeInterSigns, joinSpacedLetters, type Box, type Line, type PageStats } from './text'

export type { PDFDocumentProxy }

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
const vendor = new URL(`${import.meta.env.BASE_URL}vendor/pdfjs/`, location.href).href

export function openPdf(data: ArrayBuffer, askPassword: (retry: boolean) => string | null) {
  const task = pdfjs.getDocument({
    data,
    cMapUrl: `${vendor}cmaps/`,
    standardFontDataUrl: `${vendor}standard_fonts/`,
    wasmUrl: `${vendor}wasm/`, // décodeurs JBIG2 et JPEG 2000, fréquents dans les scans
    iccUrl: `${vendor}iccs/`,
  })
  return new Promise<PDFDocumentProxy>((resolve, reject) => {
    task.onPassword = (submit: (password: string) => void, reason: number) => {
      const password = askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD)
      if (password !== null) return submit(password)
      reject(new Error('Ce PDF est protégé par un mot de passe.'))
      void task.destroy()
    }
    task.promise.then(resolve, reject)
  })
}

type Matrix = number[]
type Viewport = ReturnType<PDFPageProxy['getViewport']>

function toBox(viewport: Viewport, points: [number, number][]): Box {
  const converted = points.map(([x, y]) => viewport.convertToViewportPoint(x, y))
  const xs = converted.map((p) => p[0] / viewport.width)
  const ys = converted.map((p) => p[1] / viewport.height)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

const middle = (box: Box) => box.y + box.h / 2

async function contentLines(page: PDFPageProxy, viewport: Viewport): Promise<Line[]> {
  const { items } = await page.getTextContent()
  const lines: Line[] = []
  let pieces: string[] = []
  let box: Box | null = null
  const endLine = () => {
    if (box) lines.push({ text: joinSpacedLetters(pieces), box })
    pieces = []
    box = null
  }
  for (const item of items) {
    if (!('str' in item)) continue
    if (item.str.trim()) {
      const [a, b, , , x, y] = item.transform as Matrix
      const norm = Math.hypot(a, b) || 1
      const [ux, uy] = [a / norm, b / norm]
      // Texte en diagonale : filigrane (« CONFIDENTIEL », « BROUILLON »…).
      if (Math.min(Math.abs(ux), Math.abs(uy)) > 0.17) continue
      const [dx, dy] = [ux * item.width, uy * item.width]
      const point = (along: number, up: number): [number, number] => [
        x + dx * along - uy * item.height * up,
        y + dy * along + ux * item.height * up,
      ]
      const itemBox = toBox(viewport, [point(0, -0.2), point(1, -0.2), point(0, 0.9), point(1, 0.9)])
      // Retour vers la gauche : un numéro de liste enregistré après son texte.
      if (box && itemBox.x + itemBox.w <= (box as Box).x) endLine()
      box = box ? union(box, itemBox) : itemBox
    } else if (item.width > 2 * Math.hypot(item.transform[2], item.transform[3])) {
      endLine() // large vide : cellule suivante d'un tableau
      continue
    }
    // Une icône est aussi large que haute ; un signe de ponctuation est étroit.
    const isIcon = countLetters(item.str) === 0 && item.width > item.height * 0.75 * item.str.length
    if (box) pieces.push(isIcon ? item.str : decodeInterSigns(item.str))
    if (item.hasEOL) endLine()
  }
  endLine()
  return lines
}

/** Valeurs saisies dans un formulaire non aplati : elles sont absentes du texte de la page. */
async function fieldLines(page: PDFPageProxy, viewport: Viewport): Promise<Line[]> {
  const lines: Line[] = []
  for (const annotation of await page.getAnnotations()) {
    if (annotation.hidden || annotation.noView || annotation.password) continue
    let text = ''
    if (annotation.subtype === 'Widget' && ['Tx', 'Ch'].includes(annotation.fieldType))
      text = [annotation.fieldValue ?? ''].flat().join(', ')
    else if (annotation.subtype === 'FreeText') text = annotation.contentsObj?.str ?? ''
    if (!text.trim()) continue
    const [x0, y0, x1, y1] = annotation.rect
    lines.push({ text, box: toBox(viewport, [[x0, y0], [x1, y1]]) })
  }
  return lines
}

export async function extractNative(page: PDFPageProxy): Promise<Line[]> {
  const viewport = page.getViewport({ scale: 1 })
  const lines = await contentLines(page, viewport)
  const fields = new Set(await fieldLines(page, viewport))
  for (const field of fields) {
    // Après son libellé (même rangée, à gauche), sinon après la dernière ligne située au-dessus.
    let at = lines.findLastIndex((l) => sameRow(l, field) && l.box.x <= field.box.x)
    if (at < 0) at = lines.findLastIndex((l) => middle(l.box) < middle(field.box))
    lines.splice(at + 1, 0, field)
  }
  return readingOrder(lines).map((line, i, ordered) => {
    const previous = ordered[i - 1]
    if (!previous) return line
    const gap = line.box.y - (previous.box.y + previous.box.h)
    const ratio = line.box.h / previous.box.h
    const isField = fields.has(line) || fields.has(previous)
    if (sameRow(line, previous)) {
      const space = line.box.x - (previous.box.x + previous.box.w)
      return { ...line, newParagraph: !isField && !isLabelOf(previous, line) && space > line.box.h * 1.5 && !/:\s*$/.test(previous.text) }
    }
    const newParagraph =
      // Remonter dans la page, c'est changer de cellule ou de colonne.
      (isField || middle(line.box) < middle(previous.box) || gap > previous.box.h * 0.6 || ratio > 1.2 || ratio < 0.8)
    return { ...line, newParagraph }
  })
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
]

export async function pageStats(page: PDFPageProxy, lines: Line[]): Promise<PageStats> {
  const { OPS } = pdfjs
  const { fnArray, argsArray } = await page.getOperatorList()
  const [x0, y0, x1, y1] = page.view
  const pageArea = (x1 - x0) * (y1 - y0)
  const stack: Matrix[] = []
  let matrix: Matrix = [1, 0, 0, 1]
  let covered = 0
  let hasGraphics = false
  fnArray.forEach((fn, i) => {
    const args = argsArray[i]
    if (fn === OPS.save) stack.push(matrix)
    else if (fn === OPS.restore) matrix = stack.pop() ?? matrix
    else if (fn === OPS.transform) matrix = multiply(matrix, Array.from(args))
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(matrix)
      if (args?.[0]) matrix = multiply(matrix, Array.from(args[0]))
    } else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? matrix
    else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageMaskXObject
    ) {
      // Une image occupe le carré unité transformé par la matrice courante.
      covered += Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])
      hasGraphics = true
    } else if (fn === OPS.constructPath || fn === OPS.paintImageMaskXObjectGroup) hasGraphics = true
  })
  return {
    text: lines.map((l) => l.text).join('\n'),
    imageCoverage: Math.min(1, covered / pageArea),
    hasGraphics,
  }
}

/** Rend la page pour l'OCR à environ 300 ppp, sous la limite de taille des canvas mobiles. */
export async function renderForOcr(page: PDFPageProxy): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(300 / 72, Math.sqrt(12e6 / (base.width * base.height)))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, viewport }).promise
  return canvas
}
