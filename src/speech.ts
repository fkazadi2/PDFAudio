import { speechChunks, type Lang } from './text'

export interface SpeechSettings { rate: number; voiceURI: string }

export const speechAvailable = 'speechSynthesis' in window

/** À appeler pendant le clic : iOS refuse la voix si le premier appel arrive après l'OCR. */
export const unlockSpeech = () => speechSynthesis.speak(new SpeechSynthesisUtterance(''))
export const stopSpeech = () => speechAvailable && speechSynthesis.cancel()

function speakChunk(text: string, lang: Lang, { rate, voiceURI }: SpeechSettings) {
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text)
    const voices = speechSynthesis.getVoices()
    const voice =
      voices.find((v) => v.voiceURI === voiceURI) ??
      voices.find((v) => v.lang.startsWith(lang) && v.localService) ??
      voices.find((v) => v.lang.startsWith(lang))
    if (voice) utterance.voice = voice
    utterance.lang = voice?.lang ?? (lang === 'fr' ? 'fr-FR' : 'en-US')
    utterance.rate = rate
    utterance.onend = () => resolve()
    utterance.onerror = ({ error }) =>
      error === 'canceled' || error === 'interrupted'
        ? resolve()
        : reject(new Error(`La voix du navigateur a échoué (${error}).`))
    speechSynthesis.speak(utterance)
  })
}

export async function speak(text: string, lang: Lang, settings: SpeechSettings, active: () => boolean) {
  for (const chunk of speechChunks(text)) {
    if (!active()) return
    await speakChunk(chunk, lang, settings)
  }
}
