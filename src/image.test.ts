import { expect, test } from 'vitest'
import { cleanScan, turnImage, type Gray } from './image'

test('tourne l’image dans le sens horaire', () => {
  const image: Gray = { data: Uint8Array.from([1, 2, 3, 4, 5, 6]), width: 3, height: 2 }
  expect(turnImage(image, 90)).toEqual({ data: Uint8Array.from([4, 1, 5, 2, 6, 3]), width: 2, height: 3 })
  expect([...turnImage(image, 180).data]).toEqual([6, 5, 4, 3, 2, 1])
  expect(turnImage(turnImage(image, 90), 270)).toEqual(image)
})

test('éclaircit une page sombre en gardant l’encre', () => {
  const width = 128
  const data = new Uint8Array(width * width).fill(110)
  for (let x = 40; x < 50; x++) data[60 * width + x] = 20
  const cleaned = cleanScan({ data, width, height: width })
  expect(cleaned.data[0]).toBe(255)
  expect(cleaned.data[60 * width + 45]).toBeLessThan(30)
})
