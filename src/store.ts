import type { OcrResult } from './ocr'

/**
 * Empreinte du contenu. L'identifiant interne d'un PDF ne suffit pas : deux documents
 * produits par le même logiciel peuvent partager le même.
 */
export async function documentId(file: File, data: ArrayBuffer): Promise<string> {
  // `crypto.subtle` n'existe qu'en HTTPS ou sur localhost.
  if (!globalThis.crypto?.subtle) return `${file.name}:${file.size}:${file.lastModified}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Résultats OCR et position de lecture, conservés sur l'appareil. Le cache est facultatif. */
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('pdfaudio', 2)
  // Version à augmenter quand l'OCR s'améliore : les anciens résultats sont alors oubliés.
  request.onupgradeneeded = () => {
    if (request.result.objectStoreNames.contains('ocr')) request.result.deleteObjectStore('ocr')
    request.result.createObjectStore('ocr')
  }
  request.onsuccess = () => {
    // Laisse un autre onglet, plus récent, mettre la base à jour.
    request.result.onversionchange = () => request.result.close()
    resolve(request.result)
  }
  request.onblocked = () => reject(new Error('Base utilisée par un autre onglet'))
  request.onerror = () => reject(request.error)
})
db.catch(() => {})

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  try {
    const request = action((await db).transaction('ocr', mode).objectStore('ocr'))
    return await new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } catch (error) {
    console.warn('Cache OCR indisponible', error)
    return undefined
  }
}

export const loadOcr = (key: string) => run<OcrResult | undefined>('readonly', (s) => s.get(key))
export const saveOcr = (key: string, result: OcrResult) => run('readwrite', (s) => s.put(result, key))

export function loadPosition(id: string): number {
  try {
    return Number(localStorage.getItem(`page:${id}`)) || 1
  } catch {
    return 1
  }
}
export function savePosition(id: string, page: number) {
  try {
    localStorage.setItem(`page:${id}`, String(page))
  } catch {
    // Stockage refusé (navigation privée) : la reprise est simplement perdue.
  }
}
