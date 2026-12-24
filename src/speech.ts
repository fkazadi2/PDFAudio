import { speechChunks, type Lang } from './text'
import { matchesLang, pickVoice } from './voices'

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

function missingVoice(voices: SpeechSynthesisVoice[], lang: Lang): string {
  const name = lang === 'fr' ? 'en français de France' : 'en anglais'
  const online = voices.some((v) => matchesLang(v, lang))
  return (
    `Aucune voix ${name} n'est installée sur cet appareil. Ajoutez-en une dans ses réglages de synthèse vocale` +
    (online ? ', ou choisissez une voix « en ligne » dans la liste : le texte lu sera alors envoyé à son fournisseur.' : '.')
  )
}

function speakChunk(text: string, lang: Lang, { rate, voiceURI }: SpeechSettings) {
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text)
    const voices = speechSynthesis.getVoices()
    const voice = pickVoice(voices, lang, voiceURI)
    // Mieux vaut prévenir que lire avec un autre accent.
    if (!voice && voices.length > 0) return reject(new Error(missingVoice(voices, lang)))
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
