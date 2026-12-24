/** Préparation des scans pour l'OCR. Logique pure, sur des images en niveaux de gris. */

export interface Gray { data: Uint8Array; width: number; height: number }
export type Turn = 0 | 90 | 180 | 270

/** Léger flou : efface le grain sans effacer les accents. */
function blur({ data, width, height }: Gray): Gray {
  const across = new Float32Array(data)
  for (let i = 1; i < data.length - 1; i++) across[i] = (data[i - 1] + 2 * data[i] + data[i + 1]) / 4
  const out = data.slice()
  for (let i = width; i < data.length - width; i++)
    out[i] = (across[i - width] + 2 * across[i] + across[i + width]) / 4
  return { data: out, width, height }
}

/** Écart typique entre pixels voisins : proche de 0 sur un fond uni, élevé sur un scan granuleux. */
export function noiseLevel({ data, width, height }: Gray): number {
  const histogram = new Uint32Array(256)
  let count = 0
  for (let i = width + 1; i < width * height - 1; i += 97) {
    histogram[Math.abs(data[i] - data[i - 1])]++
    count++
  }
  let seen = 0
  for (let level = 0; level < 256; level++) {
    seen += histogram[level]
    if (seen >= count / 2) return level
  }
  return 0
}

/** Éclaire uniformément la page : chaque pixel est comparé au papier qui l'entoure. */
function flattenBackground({ data, width, height }: Gray): Gray {
  const cell = 32
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  // Teinte du papier par case : le 80e centile résiste au texte comme aux points blancs.
  const paper = new Float32Array(cols * rows)
  const histogram = new Uint32Array(256)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      histogram.fill(0)
      let count = 0
      for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y += 2)
        for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x += 2) {
          histogram[data[y * width + x]]++
          count++
        }
      let level = 255
      for (let above = histogram[255]; level > 0 && above < count * 0.2; ) above += histogram[--level]
      paper[r * cols + c] = level
    }
  // Une case entièrement encrée prend la teinte de ses voisines.
  const smooth = new Float32Array(paper.length)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let max = 1
      for (let j = Math.max(0, r - 1); j <= Math.min(rows - 1, r + 1); j++)
        for (let i = Math.max(0, c - 1); i <= Math.min(cols - 1, c + 1); i++) max = Math.max(max, paper[j * cols + i])
      smooth[r * cols + c] = max
    }
  const out = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) {
    const fy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const r0 = Math.floor(fy)
    const r1 = Math.min(rows - 1, r0 + 1)
    for (let x = 0; x < width; x++) {
      const fx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cell - 0.5))
      const c0 = Math.floor(fx)
      const c1 = Math.min(cols - 1, c0 + 1)
      const top = smooth[r0 * cols + c0] * (c0 + 1 - fx) + smooth[r0 * cols + c1] * (fx - c0)
      const bottom = smooth[r1 * cols + c0] * (c0 + 1 - fx) + smooth[r1 * cols + c1] * (fx - c0)
      const background = top * (r0 + 1 - fy) + bottom * (fy - r0)
      out[y * width + x] = Math.min(255, (data[y * width + x] / background) * 255)
    }
  }
  return { data: out, width, height }
}

/** Blanchit le papier et noircit l'encre, sans perdre les nuances intermédiaires. */
function boostContrast(image: Gray): Gray {
  return { ...image, data: image.data.map((v) => Math.max(0, Math.min(255, ((v - 40) / 175) * 255))) }
}

export function cleanScan(image: Gray): Gray {
  const noise = noiseLevel(image)
  let cleaned = image
  for (let pass = 0; pass < (noise > 15 ? 2 : noise > 1 ? 1 : 0); pass++) cleaned = blur(cleaned)
  return boostContrast(flattenBackground(cleaned))
}

/** Tourne l'image dans le sens horaire. */
export function turnImage(image: Gray, turn: Turn): Gray {
  if (turn === 0) return image
  const { data, width, height } = image
  const out = new Uint8Array(data.length)
  const w = turn === 180 ? width : height
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [tx, ty] =
        turn === 90 ? [height - 1 - y, x] : turn === 180 ? [width - 1 - x, height - 1 - y] : [y, width - 1 - x]
      out[ty * w + tx] = data[y * width + x]
    }
  return { data: out, width: w, height: turn === 180 ? height : width }
}
