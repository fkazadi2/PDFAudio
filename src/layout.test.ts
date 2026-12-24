import { expect, test } from 'vitest'
import { dropNoise, readability, splitColumns, type WordLine } from './layout'

/** Place des groupes de mots : { position x: texte }. */
const row = (y: number, groups: Record<number, string>, confidence = 90): WordLine => ({
  newParagraph: false,
  words: Object.entries(groups).flatMap(([start, text]) => {
    let x = Number(start)
    return text.split(' ').map((t) => {
      const word = { text: t, confidence, box: { x, y, w: t.length * 10, h: 20 } }
      x += t.length * 10 + 8
      return word
    })
  }),
})
const text = (lines: WordLine[]) => lines.map((l) => l.words.map((w) => w.text).join(' '))

test('lit la colonne gauche puis la droite, titres en pleine largeur à part', () => {
  const lines = [
    row(0, { 0: 'un titre qui traverse toute la page du document entier' }),
    ...[1, 2, 3, 4].map((i) => row(i * 30, { 0: `gauche ligne numéro ${i}`, 300: `droite ligne numéro ${i}` })),
    row(150, { 0: 'une conclusion qui traverse toute la page du document' }),
  ]
  const result = text(splitColumns(lines))
  expect(result[0]).toMatch(/^un titre/)
  expect(result.slice(1, 5).every((l) => l.startsWith('gauche'))).toBe(true)
  expect(result.slice(5, 9).every((l) => l.startsWith('droite'))).toBe(true)
  expect(result[9]).toMatch(/^une conclusion/)
})

test('sépare les colonnes même si la première ligne est courte', () => {
  const lefts = ['une ligne courte', 'une ligne bien plus longue', 'une ligne assez longue', 'une ligne de fin']
  const lines = lefts.map((l, i) => row(i * 30, { 0: l, 290: `droite numéro ${i} ici` }))
  expect(text(splitColumns(lines)).slice(0, 4)).toEqual(lefts)
})

test('laisse un tableau ligne par ligne', () => {
  const lines = [1, 2, 3, 4, 5].map((i) => row(i * 30, { 0: `Article ${i}`, 300: `${i}0 €` }))
  expect(splitColumns(lines)).toEqual(lines)
})

test('rejette les lettres isolées inventées', () => {
  const noise = row(0, { 0: 'a n 5 e' }, 20)
  const real = row(30, { 0: 'Il y a trois pages' })
  expect(text(dropNoise([noise, real]))).toEqual(['Il y a trois pages'])
  expect(readability([noise]).ratio).toBe(0)
  expect(readability([real]).ratio).toBeGreaterThan(0.75)
})
