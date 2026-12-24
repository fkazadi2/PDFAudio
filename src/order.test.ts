import { expect, test } from 'vitest'
import { readingOrder } from './order'
import type { Line } from './text'

const at = (text: string, x: number, y: number, w = 0.4): Line => ({ text, box: { x, y, w, h: 0.02 } })
const order = (...lines: Line[]) => readingOrder(lines).map((l) => l.text)

test('replace une liste et ses numéros enregistrés à la fin', () => {
  expect(
    order(at('Titre', 0.17, 0.1), at('Intro', 0.1, 0.2), at('Suite', 0.1, 0.5), at('01', 0.1, 0.1, 0.05),
      at('premier', 0.14, 0.3), at('second', 0.14, 0.4), at('1', 0.1, 0.3, 0.02), at('2', 0.1, 0.4, 0.02)),
  ).toEqual(['01', 'Titre', 'Intro', '1', 'premier', '2', 'second', 'Suite'])
})

test('garde les colonnes et les cellules de tableau', () => {
  const columns = [at('g1', 0, 0.1), at('g2', 0, 0.2), at('d1', 0.5, 0.1), at('d2', 0.5, 0.2)]
  expect(order(...columns)).toEqual(['g1', 'g2', 'd1', 'd2'])
  const table = [at('a1', 0, 0.1), at('a2', 0, 0.13), at('b1', 0.5, 0.1), at('b2', 0.5, 0.13), at('c1', 0, 0.2), at('d1', 0.5, 0.2)]
  expect(order(...table)).toEqual(['a1', 'a2', 'b1', 'b2', 'c1', 'd1'])
})
