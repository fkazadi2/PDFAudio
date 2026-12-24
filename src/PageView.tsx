import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from './pdf'
import type { Sentence } from './text'

interface Props {
  pdf: PDFDocumentProxy
  pageNo: number
  zoom: number
  /** Redressement d'une page scannée de travers, en degrés. */
  turn: number
  sentences: Sentence[]
  current: number
  onPick: (index: number) => void
  onError: (error: unknown) => void
}

export function PageView({ pdf, pageNo, zoom, turn, sentences, current, onPick, onError }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!width) return
    let cancelled = false
    let task: { cancel(): void } | undefined
    void (async () => {
      try {
        const page = await pdf.getPage(pageNo)
        if (cancelled) return
        const rotation = (page.rotate + turn) % 360
        const base = page.getViewport({ scale: 1, rotation })
        const cssWidth = Math.min(width, 900) * zoom
        const ideal = (cssWidth / base.width) * devicePixelRatio
        const scale = Math.min(ideal, Math.sqrt(12e6 / (base.width * base.height)))
        const viewport = page.getViewport({ scale, rotation })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        canvas.setAttribute('aria-label', `Page ${pageNo}`)
        const rendering = page.render({ canvas, viewport })
        task = rendering
        await rendering.promise
        if (!cancelled) host.current?.replaceChildren(canvas)
      } catch (error) {
        if (!cancelled) onError(error)
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, pageNo, zoom, turn, width, onError])

  return (
    <div className="frame" ref={frame}>
      <div className="page" style={{ width: Math.min(width, 900) * zoom }}>
        <div ref={host} />
        {sentences.map((sentence, i) =>
          sentence.boxes.map((box, j) => (
            <div
              key={`${i}-${j}`}
              className={i === current ? 'mark current' : 'mark'}
              onClick={() => onPick(i)}
              style={{
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.w * 100}%`,
                height: `${box.h * 100}%`,
              }}
            />
          )),
        )}
      </div>
    </div>
  )
}
