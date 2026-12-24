import { createWorker, OEM, type Worker } from 'tesseract.js'
import type { Line } from './text'

const vendor = new URL(`${import.meta.env.BASE_URL}vendor/tesseract`, location.href).href
const MIN_CONFIDENCE = 40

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

async function recognize(render: () => Promise<HTMLCanvasElement>, progress: typeof onProgress) {
  const tesseract = await getWorker()
  const canvas = await render()
  onProgress = progress
  const { data } = await tesseract.recognize(canvas, {}, { blocks: true })
  const { width, height } = canvas
  canvas.width = canvas.height = 0 // libère la mémoire sans attendre
  const lines: Line[] = []
  for (const block of data.blocks ?? [])
    for (const paragraph of block.paragraphs)
      paragraph.lines
        .filter((line) => line.confidence >= MIN_CONFIDENCE)
        .forEach(({ text, bbox }, i) =>
          lines.push({
            text,
            newParagraph: i === 0,
            box: {
              x: bbox.x0 / width,
              y: bbox.y0 / height,
              w: (bbox.x1 - bbox.x0) / width,
              h: (bbox.y1 - bbox.y0) / height,
            },
          }),
        )
  return lines
}

/** Reconnaît une page à la fois, pour limiter la mémoire utilisée. */
export function ocr(render: () => Promise<HTMLCanvasElement>, progress: typeof onProgress) {
  const job = queue.then(() => recognize(render, progress))
  queue = job.catch(() => {})
  return job
}
