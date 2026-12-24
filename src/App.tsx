import { useCallback, useEffect, useRef, useState } from 'react'
import { readPage, type Mode, type PageContent } from './content'
import { PageView } from './PageView'
import { openPdf, type PDFDocumentProxy } from './pdf'
import { speak, speechAvailable, stopSpeech, unlockSpeech } from './speech'
import { documentId, loadPosition, savePosition } from './store'
import { byQuality, isNatural, matchesLang } from './voices'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function App() {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const docId = useRef('')
  const [name, setName] = useState('')
  const [pageNo, setPageNo] = useState(1)
  const [loaded, setLoaded] = useState<{ pdf: PDFDocumentProxy; pageNo: number; content: PageContent } | null>(null)
  // Le texte n'est affiché que s'il appartient à la page visible.
  const content = loaded?.pdf === pdf && loaded?.pageNo === pageNo ? loaded.content : null
  const [progress, setProgress] = useState<Record<number, number>>({})
  const [current, setCurrent] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState('')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [settings, setSettings] = useState({ rate: 1, voiceURI: '' })

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const cache = useRef(new Map<number, Promise<PageContent>>())
  const pdfRef = useRef<PDFDocumentProxy | null>(null)
  const loadId = useRef(0)
  const runId = useRef(0) // change à chaque lecture ou arrêt : invalide la boucle précédente
  const list = useRef<HTMLOListElement>(null)

  const showError = useCallback((e: unknown) => setError(message(e)), [])

  useEffect(() => {
    if (!speechAvailable) return
    const update = () => setVoices(speechSynthesis.getVoices())
    update()
    speechSynthesis.addEventListener('voiceschanged', update)
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', update)
      stopSpeech()
    }
  }, [])

  const getContent = useCallback((doc: PDFDocumentProxy, page: number, mode?: Mode) => {
    const known = cache.current.get(page)
    if (known && !mode) return known
    const pages = cache.current
    const job = readPage(doc, docId.current, page, mode ?? 'auto', (value) => {
      if (pdfRef.current === doc) setProgress((p) => ({ ...p, [page]: value }))
    })
    pages.set(page, job)
    job.catch(() => pages.get(page) === job && pages.delete(page))
    return job
  }, [])

  const stop = useCallback(() => {
    runId.current++
    stopSpeech()
    setPlaying(false)
  }, [])

  async function load(file: File) {
    const id = ++loadId.current
    stop()
    setError('')
    try {
      const data = await file.arrayBuffer()
      const newId = await documentId(file, data) // avant openPdf, qui vide `data`
      const doc = await openPdf(data, (retry) =>
        window.prompt(retry ? 'Mot de passe incorrect. Réessayez :' : 'Mot de passe du PDF :'),
      )
      if (id !== loadId.current) return void doc.loadingTask.destroy()
      void pdfRef.current?.loadingTask.destroy()
      pdfRef.current = doc
      docId.current = newId
      cache.current = new Map()
      setProgress({})
      setLoaded(null)
      setCurrent(-1)
      setPageNo(Math.min(loadPosition(newId), doc.numPages))
      setName(file.name)
      setPdf(doc)
    } catch (e) {
      if (id === loadId.current) setError(`Impossible d'ouvrir ce fichier. ${message(e)}`)
    }
  }

  useEffect(() => {
    if (!pdf) return
    savePosition(docId.current, pageNo)
    setLoaded(null)
    let cancelled = false
    // Court délai : feuilleter vite ne lance pas un OCR par page traversée.
    const timer = setTimeout(() => {
      getContent(pdf, pageNo).then(
        (c) => !cancelled && setLoaded({ pdf, pageNo, content: c }),
        (e) => !cancelled && showError(e),
      )
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [pdf, pageNo, getContent, showError])

  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [current, content])

  async function play(from: number) {
    if (!pdf) return
    if (!speechAvailable) return setError('Ce navigateur ne propose pas la lecture à voix haute.')
    stopSpeech()
    unlockSpeech()
    const run = ++runId.current
    const active = () => run === runId.current
    setError('')
    setPlaying(true)
    try {
      for (let page = pageNo, start = from; page <= pdf.numPages; page++, start = 0) {
        setPageNo(page)
        setCurrent(-1)
        const { sentences, lang } = await getContent(pdf, page)
        if (!active()) return
        // Prépare la page suivante pendant la lecture, pour éviter un silence.
        if (page < pdf.numPages) getContent(pdf, page + 1).catch(() => {})
        for (let i = start; i < sentences.length; i++) {
          setCurrent(i)
          await speak(sentences[i].text, lang, settingsRef.current, active)
          if (!active()) return
        }
      }
      setCurrent(-1)
    } catch (e) {
      if (active()) showError(e)
    }
    if (active()) setPlaying(false)
  }

  function goTo(page: number) {
    if (!pdf || !(page >= 1 && page <= pdf.numPages)) return
    stop()
    setCurrent(-1)
    setPageNo(page)
  }

  async function reread(mode: Mode) {
    if (!pdf) return
    stop()
    setCurrent(-1)
    setLoaded(null)
    setError('')
    const job = getContent(pdf, pageNo, mode)
    try {
      const result = await job
      if (cache.current.get(pageNo) === job && shown.current === pageNo) setLoaded({ pdf, pageNo, content: result })
    } catch (e) {
      showError(e)
    }
  }
  const shown = useRef(pageNo)
  shown.current = pageNo

  const percent = progress[pageNo]
  const status = content
    ? content.source === 'ocr' ? 'PDF aplati : texte reconnu par OCR' : 'PDF non aplati : texte extrait directement'
    : percent === undefined ? 'Analyse de la page…' : `Page aplatie : OCR en cours, ${Math.round(percent * 100)} %`

  const picker = (
    <label className="button">
      Ouvrir un PDF
      <input
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void load(file)
        }}
      />
    </label>
  )

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const file = e.dataTransfer.files[0]
        if (file) void load(file)
      }}
    >
      <header>
        <h1>PDFAudio</h1>
        <span className="name">{name}</span>
        {picker}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!pdf ? (
        <main className="empty">
          <h2>Écoutez vos PDF</h2>
          <p>Ouvrez ou déposez un PDF, aplati ou non. Le fichier reste sur votre appareil.</p>
        </main>
      ) : (
        <>
          <nav className="controls" aria-label="Lecture">
            <button className="primary" onClick={() => (playing ? stop() : void play(Math.max(current, 0)))}>
              {playing ? 'Pause' : 'Écouter'}
            </button>
            <span className="group">
              <button aria-label="Page précédente" disabled={pageNo <= 1} onClick={() => goTo(pageNo - 1)}>‹</button>
              <span data-testid="page">{pageNo} / {pdf.numPages}</span>
              <button aria-label="Page suivante" disabled={pageNo >= pdf.numPages} onClick={() => goTo(pageNo + 1)}>›</button>
            </span>
            <span className="group">
              <button aria-label="Réduire" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)}>−</button>
              <span>{Math.round(zoom * 100)} %</span>
              <button aria-label="Agrandir" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>+</button>
            </span>
            <label>
              Vitesse{' '}
              <select value={settings.rate} onChange={(e) => setSettings({ ...settings, rate: Number(e.target.value) })}>
                {[0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{String(r).replace('.', ',')}×</option>)}
              </select>
            </label>
            <label>
              Voix{' '}
              <select value={settings.voiceURI} onChange={(e) => setSettings({ ...settings, voiceURI: e.target.value })}>
                <option value="">Automatique</option>
                {voices
                  .filter((v) => matchesLang(v, 'fr') || matchesLang(v, 'en'))
                  .sort(byQuality)
                  .map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang}{isNatural(v) ? ', naturelle' : ''}{v.localService ? '' : ', en ligne'})
                    </option>
                  ))}
              </select>
            </label>
          </nav>
          <main className="reader">
            <PageView
              pdf={pdf} pageNo={pageNo} zoom={zoom} current={current}
              sentences={content?.sentences ?? []} onPick={(i) => void play(i)} onError={showError}
            />
            <aside aria-label="Texte de la page">
              <p className="status" role="status">{status}</p>
              {content && (content.source === 'native'
                ? <button onClick={() => void reread('ocr')}>Texte incorrect ? Lancer l'OCR</button>
                : content.hasNative && <button onClick={() => void reread('native')}>Revenir au texte d'origine</button>)}
              {content?.sentences.length === 0 && <p>Aucun texte trouvé sur cette page.</p>}
              <ol ref={list}>
                {content?.sentences.map((s, i) => (
                  <li key={i}>
                    <button aria-current={i === current || undefined} onClick={() => void play(i)}>{s.text}</button>
                  </li>
                ))}
              </ol>
            </aside>
          </main>
        </>
      )}
    </div>
  )
}
