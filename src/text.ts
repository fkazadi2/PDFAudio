/** Logique pure : choix extraction/OCR et découpage en phrases. */

/** Rectangle en fractions (0 à 1) de la page affichée. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Line { text: string; box: Box; newParagraph?: boolean }
export interface Sentence { text: string; boxes: Box[] }
export type Lang = 'fr' | 'en'

export const countLetters = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0

const SPELLED_RUN = /(?<!\S)(?:\p{L}\s+){4,}\p{L}(?!\S)/gu

/** La ligne contient-elle un mot épelé, comme « C O N T R A T » ? */
export const hasSpelledRun = (text: string) => text.search(SPELLED_RUN) >= 0

/**
 * Recolle les titres décoratifs aux lettres espacées. `pieces` sont les fragments d'une ligne ;
 * les espaces entre mots y sont des fragments à part. Un fragment long couvre plusieurs mots,
 * dont les limites sont perdues : il est laissé tel quel, pour l'OCR.
 */
export function joinSpacedLetters(pieces: string[]): string {
  const join = (piece: string, minimum: number) => {
    const tokens = piece.trim().split(/\s+/)
    const single = tokens.filter((t) => /^[\p{L}\p{N}]$/u.test(t)).length
    const joined = tokens.join('')
    const isSpaced = tokens.length >= minimum && single / tokens.length >= 0.75 && joined.length <= 20
    return isSpaced ? piece.replace(/(?<=\S)\s+(?=\S)/g, '') : piece
  }
  const repaired = pieces.map((p) => join(p, 4))
  // « D E » n'est recollé qu'à côté d'un mot clairement espacé.
  const isTitle = repaired.some((p, i) => p !== pieces[i])
  return repaired.map((p) => (isTitle && p === p.toUpperCase() ? join(p, 2) : p)).join('')
}

/** Page surtout épelée lettre par lettre : lettres espacées, ou mauvaise couche OCR d'origine. */
export function isSpelledOut(text: string): boolean {
  const spelled = countLetters((text.match(SPELLED_RUN) ?? []).join(''))
  if (spelled > countLetters(text) * 0.2) return true
  const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w))
  const single = words.filter((w) => /^[^\p{L}]*\p{L}[^\p{L}]*$/u.test(w) && !/^[^\p{L}]*[aày]/iu.test(w))
  return words.length >= 20 && single.length / words.length > 0.2
}

/** Retire les en-têtes et pieds de page, reconnus à leur répétition sur une page voisine. */
export function dropRepeatedMargins(lines: Line[], neighbours: Line[][]): Line[] {
  const inMargin = ({ box }: Line) => box.y + box.h < 0.08 || box.y > 0.92
  const key = (line: Line) => line.text.replace(/[\p{N}\s]+/gu, '')
  const repeated = new Set(neighbours.flat().filter(inMargin).map(key))
  return lines.filter((line) => !(inMargin(line) && repeated.has(key(line))))
}

/** Le texte contient-il surtout des caractères sans signification ? */
export function isUnreadable(text: string): boolean {
  const junk = text.match(/[\p{Co}\p{Cc}\uFFFD]/gu)?.filter((c) => !/\s/.test(c)).length ?? 0
  return junk / (countLetters(text) + junk || 1) > 0.15 || isSpelledOut(text)
}

export interface PageStats {
  text: string
  /** Part de la page couverte par des images (0 à 1). */
  imageCoverage: number
  /** La page contient-elle un dessin quelconque (image ou tracé) ? */
  hasGraphics: boolean
}

export function needsOcr({ text, imageCoverage, hasGraphics }: PageStats): boolean {
  const letters = countLetters(text)
  // Page vide, ou texte converti en tracés, ou scan sans couche de texte.
  if (letters < 40) return hasGraphics
  if (isUnreadable(text)) return true
  // Scan portant seulement un tampon ou un bandeau de signature en vrai texte.
  return imageCoverage > 0.6 && letters < 200
}

const ABBREVIATIONS = new Set(
  'm mm mme mmes mlle dr pr me st ste art al cf ex p pp n no vol fig env tél mr mrs ms vs'.split(' '),
)

function sentenceEnds(text: string): number[] {
  const ends: number[] = []
  let start = 0
  for (const match of text.matchAll(/[.!?…]+\s*["»”)\]]*\s+/g)) {
    const end = match.index + match[0].length
    if (!/^[\p{Lu}\p{N}"«“(\[—–•-]/u.test(text.slice(end))) continue
    if (match[0].trim() === '.') {
      const before = text.slice(start, match.index)
      const word = before.match(/[\p{L}\p{N}]+$/u)?.[0] ?? ''
      const isInitial = /^\p{Lu}$/u.test(word)
      const isNumbering = /^\s*[\p{N}.]+$/u.test(before)
      if (isInitial || isNumbering || ABBREVIATIONS.has(word.toLowerCase())) continue
    }
    ends.push(end)
    start = end
  }
  if (start < text.length) ends.push(text.length)
  return ends
}

/** Ponctuation d'Inter 4, à partir de U+E081 : variantes alignées sur les majuscules et les chiffres. */
const INTER_SIGNS = '()[]{}@-–‒—•◦⁃‣⁌⁍:,.:;<>≤≥=≠+−×÷±≈~*'

/** Inter, police très répandue, code certains signes hors d'Unicode : « (ARSP) » perdrait ses parenthèses. */
export const decodeInterSigns = (text: string) =>
  text.replace(/[\uE081-\uE0A4]/g, (c) => INTER_SIGNS[c.charCodeAt(0) - 0xe081])

/** Remplace les signes que le PDF n'encode pas par un blanc : « 86?033 » ne doit pas devenir « 86033 ». */
const speakable = (text: string) =>
  text.replace(/[\p{Co}\uFFFD]/gu, ' ').replace(/\s+/g, ' ').replace(/ ([.,)])/g, '$1').trim()

const COMPOUND_START = /(^|['’])(sous|peut|celui|celle|ceux|celles|lui|elle|eux|vous|nous|demi|mi|non|vice|ex|avant|après|contre|quelques|ci|au|par|là)$/i

/** Assemble les lignes en phrases, en gardant leur emplacement sur la page. */
export function buildSentences(lines: Line[]): Sentence[] {
  const known = lines.map((l) => l.text).join('\n').toLowerCase()
  const sentences: Sentence[] = []
  let text = ''
  let origin: { line: Line; char: number }[] = []

  const flush = () => {
    let start = 0
    for (const end of sentenceEnds(text)) {
      const spoken = text.slice(start, end).trim()
      if (countLetters(spoken) > 0) {
        const spans = new Map<Line, [number, number]>()
        for (const { line, char } of origin.slice(start, end)) {
          const span = spans.get(line)
          if (span) span[1] = char + 1
          else spans.set(line, [char, char + 1])
        }
        const boxes = [...spans].map(([line, [from, to]]) => ({
          ...line.box,
          x: line.box.x + (line.box.w * from) / line.text.length,
          w: (line.box.w * (to - from)) / line.text.length,
        }))
        sentences.push({ text: spoken, boxes })
      }
      start = end
    }
    text = ''
    origin = []
  }

  for (const raw of lines) {
    const line = { ...raw, text: speakable(raw.text) }
    if (!line.text) continue
    // Une ligne qui commence en minuscule poursuit la phrase, même si la mise en page la sépare.
    const continues = /[\p{L},-]$/u.test(text) && /^\p{Ll}/u.test(line.text)
    if (raw.newParagraph && !continues) flush()
    const broken = text.match(/([\p{L}'’-]*\p{L})([-\u00AD])$/u)
    if (broken && /^\p{L}/u.test(line.text)) {
      // Mot coupé en fin de ligne : le trait d'union disparaît, sauf dans un mot composé.
      const end = line.text.match(/^\p{L}+/u)![0]
      const isCompound =
        broken[2] === '-' &&
        (/^\p{Lu}/u.test(end) || broken[1].includes('-') || COMPOUND_START.test(broken[1]) ||
          known.includes(`${broken[1]}-${end}`.toLowerCase()))
      if (!isCompound) {
        text = text.slice(0, -1)
        origin.pop()
      }
    } else if (text) {
      text += ' '
      origin.push(origin[origin.length - 1])
    }
    text += line.text
    for (let char = 0; char < line.text.length; char++) origin.push({ line, char })
  }
  flush()
  return sentences
}

const COMMON: Record<Lang, RegExp> = {
  fr: /(?<!\p{L})(le|la|les|des|du|une|est|et|dans|pour|que|qui|sur|au|avec|vous)(?!\p{L})/giu,
  en: /(?<!\p{L})(the|of|and|to|in|is|that|for|with|are|this|be|was|you|by)(?!\p{L})/giu,
}

export function detectLang(text: string): Lang {
  const score = (lang: Lang) => text.match(COMMON[lang])?.length ?? 0
  return score('en') > score('fr') ? 'en' : 'fr'
}

/** Coupe les longues phrases : certaines voix s'interrompent au-delà d'environ 15 s. */
export function speechChunks(text: string, max = 200): string[] {
  const chunks: string[] = []
  let rest = text
  while (rest.length > max) {
    const head = rest.slice(0, max)
    const comma = Math.max(...[', ', '; ', ': '].map((s) => head.lastIndexOf(s)))
    const space = head.lastIndexOf(' ')
    const cut = comma > max / 3 ? comma + 1 : space > 0 ? space : max
    chunks.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) chunks.push(rest)
  return chunks
}
