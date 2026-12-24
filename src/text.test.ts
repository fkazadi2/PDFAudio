import { expect, test } from 'vitest'
import { buildSentences, decodeInterSigns, detectLang, dropRepeatedMargins, isSpelledOut, joinSpacedLetters, needsOcr, speechChunks, type Line } from './text'

const line = (text: string, newParagraph = false): Line => ({ text, newParagraph, box: { x: 0, y: 0, w: 1, h: 0.1 } })
const texts = (...lines: Line[]) => buildSentences(lines).map((s) => s.text)
const long = 'Un texte tout à fait lisible. '.repeat(20)

test('choisit le texte direct ou l’OCR', () => {
  const page = { imageCoverage: 0, hasGraphics: false }
  expect(needsOcr({ ...page, text: long })).toBe(false)
  expect(needsOcr({ ...page, text: '' })).toBe(false) // page blanche
  expect(needsOcr({ text: '', imageCoverage: 1, hasGraphics: true })).toBe(true) // scan
  expect(needsOcr({ text: '', imageCoverage: 0, hasGraphics: true })).toBe(true) // tracés
  expect(needsOcr({ text: long, imageCoverage: 1, hasGraphics: true })).toBe(false) // scan déjà reconnu
  expect(needsOcr({ text: 'Signé électroniquement par Jeanne Martin le 3 mars', imageCoverage: 1, hasGraphics: true })).toBe(true)
  expect(needsOcr({ ...page, text: '\uE001\uE002\uE003 abc '.repeat(30) })).toBe(true) // police illisible
})

test('recolle les lignes et les mots coupés', () => {
  expect(texts(line('Une phrase cou-'), line('pée en deux. Une autre.'))).toEqual(['Une phrase coupée en deux.', 'Une autre.'])
})

test('garde le trait d’union des mots composés', () => {
  expect(texts(line('La sous-'), line('traitance reste.'))).toEqual(['La sous-traitance reste.'])
  expect(texts(line('Combien en a-t-'), line('on reçu ?'))).toEqual(['Combien en a-t-on reçu ?'])
  expect(texts(line('Province de Maï-'), line('Ndombe.'))).toEqual(['Province de Maï-Ndombe.'])
  expect(texts(line('Un porte-clé et un porte-'), line('clé.'))).toEqual(['Un porte-clé et un porte-clé.'])
})

test('respecte abréviations, numérotation et paragraphes', () => {
  expect(texts(line('M. Dupont et J. Martin sont là. Vraiment ? Oui.'))).toEqual(['M. Dupont et J. Martin sont là.', 'Vraiment ?', 'Oui.'])
  expect(texts(line('1. Introduction'), line('Le texte.', true))).toEqual(['1. Introduction', 'Le texte.'])
})

test('place chaque phrase sur sa part de ligne', () => {
  const [a, b] = buildSentences([line('Abcd. Efgh.')])
  expect(a.boxes[0].x).toBe(0)
  expect(b.boxes[0].x).toBeCloseTo(6 / 11)
  expect(b.boxes[0].x + b.boxes[0].w).toBeCloseTo(1)
})

test('détecte la langue et coupe les longues phrases sans rien perdre', () => {
  expect(detectLang('Le chat est dans la maison')).toBe('fr')
  expect(detectLang('The cat is in the house')).toBe('en')
  const chunks = speechChunks(long.trim())
  expect(chunks.every((c) => c.length <= 200)).toBe(true)
  expect(chunks.join(' ')).toBe(long.trim())
})

test('repère un texte épelé lettre par lettre', () => {
  expect(isSpelledOut('L e p r é s e n t c o n t r a t')).toBe(true)
  expect(isSpelledOut('Il y a une personne à Paris, M. Dupont, et J. Martin a le plan B.')).toBe(false)
  expect(isSpelledOut(long)).toBe(false)
  expect(needsOcr({ text: 'L e c o n t r a t '.repeat(20), imageCoverage: 0, hasGraphics: false })).toBe(true)
})

test('ne coupe pas une phrase entre deux blocs', () => {
  expect(texts(line('Le contrat est'), line('conclu hier.', true))).toEqual(['Le contrat est conclu hier.'])
})

test('recolle un titre décoratif sans relancer l’OCR', () => {
  expect(joinSpacedLetters(['N O T E', ' ', 'T E C H N I Q U E', ' ', 'D E', ' ', 'V E N T E'])).toBe('NOTE TECHNIQUE DE VENTE')
  expect(joinSpacedLetters(['Il y a un plan A B'])).toBe('Il y a un plan A B')
  expect(joinSpacedLetters(['il y a'])).toBe('il y a')
  const page = { imageCoverage: 0, hasGraphics: true }
  expect(needsOcr({ ...page, text: `N O T E T E C H N I Q U E ${long}` })).toBe(false)
})

test('retire les pieds de page répétés, pas le contenu', () => {
  const at = (text: string, y: number): Line => ({ text, box: { x: 0, y, w: 1, h: 0.01 } })
  const page = (n: number) => [at('Même titre', 0.3), at(`Rapport - ${n}`, 0.95), at(`Note propre ${'abc'[n]}`, 0.96)]
  expect(dropRepeatedMargins(page(1), [page(2)]).map((l) => l.text)).toEqual(['Même titre', 'Note propre b'])
})

test('ne colle pas deux nombres séparés par un signe illisible', () => {
  expect(texts(line('Loi 86\uE000033 \uE001article 13\uE002.'))).toEqual(['Loi 86 033 article 13.'])
})

test('retrouve la ponctuation propre à la police Inter', () => {
  expect(decodeInterSigns('Loi 86\uE088033 \uE081PME\uE082 \uE092 \uE09D243 \uE0A4')).toBe('Loi 86-033 (PME) : +243 *')
})
