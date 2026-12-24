import { createWorker, OEM, type Worker } from 'tesseract.js'
import { cleanScan, turnImage, type Gray, type Turn } from './image'
import { dropNoise, readability, splitColumns, toLines, type WordLine } from './layout'
import type { Line } from './text'

const vendor = new URL(`${import.meta.env.BASE_URL}vendor/tesseract`, location.href).href

export interface OcrResult {
  /** Emplacements exprimés dans la page redressée. */
  lines: Line[]
  /** Rotation horaire à appliquer pour remettre la page à l'endroit. */
  turn: Turn
}

let worker: Promise<Worker> | null = null
let queue: Promise<unknown> = Promise.resolve()
let onProgress: (progress: number) => void = () => {}

function getWorker() {
  worker ??= createWorker(['fra', 'eng'], OEM.LSTM_ONLY, {
    workerPath: `${vendor}/worker.min.js`,
    corePath: vendor,
    langPath: `${vendor}/lang`,
    logger: (m) => m.status === 'recognizing text' && onProgress(m.progress),
  }).catch((error) => {
    worker = null // permet de réessayer
    throw error
  })
  return worker
}

function toGray(canvas: HTMLCanvasElement): Gray {
  const { width, height } = canvas
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++)
    data[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  canvas.width = canvas.height = 0 // libère la mémoire sans attendre
  return { data, width, height }
}

function toCanvas({ data, width, height }: Gray): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const image = new ImageData(width, height)
  for (let i = 0; i < data.length; i++) {
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = data[i]
    image.data[i * 4 + 3] = 255
  }
  canvas.getContext('2d')!.putImageData(image, 0, 0)
  return canvas
}

async function readWords(tesseract: Worker, image: Gray): Promise<WordLine[]> {
  const canvas = toCanvas(image)
  const { data } = await tesseract.recognize(canvas, {}, { blocks: true })
  canvas.width = canvas.height = 0
  return (data.blocks ?? []).flatMap((block) =>
    block.paragraphs.flatMap((paragraph) =>
      paragraph.lines
        .filter((line) => line.words.length > 0)
        .map((line, i) => ({
          newParagraph: i === 0,
          words: line.words.map(({ text, confidence, bbox }) => ({
            text,
            confidence,
            box: { x: bbox.x0, y: bbox.y0, w: bbox.x1 - bbox.x0, h: bbox.y1 - bbox.y0 },
          })),
        })),
    ),
  )
}

async function recognize(
  render: () => Promise<HTMLCanvasElement>,
  progress: typeof onProgress,
): Promise<OcrResult> {
  const tesseract = await getWorker()
  const image = cleanScan(toGray(await render()))
  let best = { lines: [] as WordLine[], turn: 0 as Turn, good: -1 }
  // Page droite d'abord ; les autres sens ne sont essayés que si le résultat est illisible.
  for (const turn of [0, 90, 270, 180] as const) {
    onProgress = progress
    const lines = await readWords(tesseract, turnImage(image, turn))
    const { good, ratio } = readability(lines)
    if (good > best.good) best = { lines, turn, good }
    if (lines.length === 0 || (ratio > 0.75 && good >= 10)) break
  }
  const sideways = best.turn === 90 || best.turn === 270
  const [width, height] = sideways ? [image.height, image.width] : [image.width, image.height]
  return { turn: best.turn, lines: toLines(splitColumns(dropNoise(best.lines)), width, height) }
}

/** Reconnaît une page à la fois, pour limiter la mémoire utilisée. */
export function ocr(render: () => Promise<HTMLCanvasElement>, progress: typeof onProgress) {
  const job = queue.then(() => recognize(render, progress))
  queue = job.catch(() => {})
  return job
}
