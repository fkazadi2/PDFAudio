/** Transforme les mots reconnus par l'OCR en lignes lisibles : rejet du bruit et colonnes. */
import { countLetters, type Box, type Line } from './text'

/** Mot reconnu ; `box` est en pixels. */
export interface Word { text: string; confidence: number; box: Box }
export interface WordLine { words: Word[]; newParagraph: boolean }

const right = (b: Box) => b.x + b.w
const lineHeight = (line: WordLine) => Math.max(...line.words.map((w) => w.box.h))

/** Quantité et part de lettres appartenant à de vrais mots, reconnus avec assurance. */
export function readability(lines: WordLine[]): { good: number; ratio: number } {
  let good = 0
  let total = 0
  for (const word of lines.flatMap((l) => l.words)) {
    const letters = countLetters(word.text)
    total += letters
    if (letters >= 2 && word.confidence >= 60) good += letters
  }
  return { good, ratio: total ? good / total : 0 }
}

/** Retire les taches lues comme des lettres, puis les lignes qui n'ont plus de sens. */
export function dropNoise(lines: WordLine[]): WordLine[] {
  const kept: WordLine[] = []
  let pendingParagraph = false
  for (const line of lines) {
    // Une puce est souvent lue « ® » ou « e ».
    const bullet = line.words.length > 1 && /^([®©=•■▪|_~*¢-]+|e)$/.test(line.words[0].text) ? 1 : 0
    const words = line.words.slice(bullet).filter((w) => w.confidence >= (countLetters(w.text) === 0 ? 75 : countLetters(w.text) <= 2 ? 50 : 25))
    const letters = words.reduce((sum, w) => sum + countLetters(w.text), 0)
    const trust = words.reduce((sum, w) => sum + w.confidence * countLetters(w.text), 0) / (letters || 1)
    const newParagraph: boolean = line.newParagraph || pendingParagraph
    if (letters === 0 || trust < 50) {
      pendingParagraph = newParagraph
      continue
    }
    pendingParagraph = false
    kept.push({ words, newParagraph })
  }
  return kept
}

/** Grand blanc au-dessus de la ligne : titre ou nouveau paragraphe. */
const isSpaced = (line: WordLine, above: WordLine) =>
  Math.min(...line.words.map((w) => w.box.y)) - Math.max(...above.words.map((w) => w.box.y + w.box.h)) >
  lineHeight(line)

interface Range { from: number; to: number }

function gaps(line: WordLine): Range[] {
  const min = lineHeight(line)
  return line.words
    .slice(1)
    .map((word, i) => ({ from: right(line.words[i].box), to: word.box.x }))
    .filter((gap) => gap.to - gap.from >= min)
}

/** Suit un couloir vertical vide à partir de la ligne `start`. */
function followGutter(lines: WordLine[], start: number, first: Range) {
  let gutter = first
  let both = 0
  let leftWords = 0
  let rightWords = 0
  let end = start
  for (; end < lines.length; end++) {
    const { words } = lines[end]
    const min = lineHeight(lines[end]) * 0.8
    const lineStart = Math.min(...words.map((w) => w.box.x))
    const lineEnd = Math.max(...words.map((w) => right(w.box)))
    // Vides de la ligne, marges comprises : une ligne peut n'occuper qu'une colonne.
    const spaces = [{ from: -Infinity, to: lineStart }, ...gaps(lines[end]), { from: lineEnd, to: Infinity }]
    // Le couloir se réduit à la partie vide commune à toutes les lignes.
    const common = spaces
      .map(({ from, to }) => ({ from: Math.max(from, gutter.from), to: Math.min(to, gutter.to) }))
      .sort((p, q) => q.to - q.from - (p.to - p.from))[0]
    if (common.to - common.from < min) break
    gutter = common
    const left = words.filter((w) => right(w.box) <= gutter.from).length
    leftWords += left
    rightWords += words.length - left
    if (left && left < words.length) both++
  }
  // Au moins 3 mots par ligne de chaque côté : sinon c'est un tableau, à lire en ligne.
  const isColumns = both >= 4 && leftWords / both >= 3 && rightWords / both >= 3
  return { end, gutter, isColumns }
}

/** Tesseract lit souvent deux colonnes comme une seule : on les sépare, gauche puis droite. */
export function splitColumns(lines: WordLine[]): WordLine[] {
  for (let start = 0; start < lines.length; start++)
    for (const gap of gaps(lines[start])) {
      const { end, gutter, isColumns } = followGutter(lines, start, gap)
      if (!isColumns) continue
      const side = (isLeft: boolean) => {
        const column = lines
          .slice(start, end)
          .map((line) => ({ ...line, words: line.words.filter((w) => right(w.box) <= gutter.from === isLeft) }))
          .filter((line) => line.words.length > 0)
        return column.map((line, i) => {
          // La seconde colonne peut poursuivre une phrase de la première.
          if (i === 0) return { ...line, newParagraph: isLeft && line.newParagraph }
          return { ...line, newParagraph: isSpaced(line, column[i - 1]) }
        })
      }
      return [
        ...lines.slice(0, start),
        ...splitColumns(side(true)),
        ...splitColumns(side(false)),
        ...splitColumns(lines.slice(end)),
      ]
    }
  return lines
}

export function toLines(lines: WordLine[], width: number, height: number): Line[] {
  return lines.map((line, i) => {
    const { words } = line
    const newParagraph = line.newParagraph || (i > 0 && isSpaced(line, lines[i - 1]))
    const x = Math.min(...words.map((w) => w.box.x))
    const y = Math.min(...words.map((w) => w.box.y))
    return {
      text: words.map((w) => w.text).join(' '),
      newParagraph,
      box: {
        x: x / width,
        y: y / height,
        w: (Math.max(...words.map((w) => right(w.box))) - x) / width,
        h: (Math.max(...words.map((w) => w.box.y + w.box.h)) - y) / height,
      },
    }
  })
}
