import { speechChunks, type Lang } from './text'
import { pickVoice } from './voices'

export interface SpeechSettings { rate: number; voiceURI: string }

export const speechAvailable = 'speechSynthesis' in window

/** À appeler pendant le clic : iOS refuse la voix si le premier appel arrive après l'OCR. */
export const unlockSpeech = () => speechSynthesis.speak(new SpeechSynthesisUtterance(''))
export const stopSpeech = () => speechAvailable && speechSynthesis.cancel()

/** Certains navigateurs chargent leurs voix en différé ; on les attend une seule fois, brièvement. */
let voicesReady: Promise<void> | undefined
function waitForVoices() {
  voicesReady ??= new Promise((resolve) => {
    if (speechSynthesis.getVoices().length > 0) return resolve()
    speechSynthesis.addEventListener('voiceschanged', () => resolve(), { once: true })
    setTimeout(resolve, 1000)
  })
  return voicesReady
}

function speakChunk(text: string, lang: Lang, { rate, voiceURI }: SpeechSettings) {
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text)
    const voices = speechSynthesis.getVoices()
    const voice = pickVoice(voices, lang, voiceURI)
    // Mieux vaut prévenir que lire avec un autre accent.
    if (!voice && voices.length > 0)
      return reject(
        new Error(
          lang === 'fr'
            ? "Aucune voix en français de France n'est installée sur cet appareil. Ajoutez-en une dans les réglages de synthèse vocale."
            : "Aucune voix anglaise n'est installée sur cet appareil.",
        ),
      )
    if (voice) utterance.voice = voice
    utterance.lang = voice?.lang.replace('_', '-') ?? (lang === 'fr' ? 'fr-FR' : 'en-US')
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
  await waitForVoices()
  for (const chunk of speechChunks(text)) {
    if (!active()) return
    await speakChunk(chunk, lang, settings)
  }
}
