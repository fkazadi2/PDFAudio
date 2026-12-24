import type { Lang } from './text'

type Voice = Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'voiceURI' | 'localService'>

/** Français de France uniquement (jamais fr-CA, fr-BE, fr-CH…). Android écrit parfois « fr_FR ». */
export function matchesLang(voice: Pick<Voice, 'lang'>, lang: Lang): boolean {
  const tag = voice.lang.replace('_', '-').toLowerCase()
  return lang === 'fr' ? tag === 'fr-fr' || tag === 'fr' : tag === 'en' || tag.startsWith('en-')
}

const NATURAL = /natural|neural|premium|enhanced|améliorée|siri/i
const ROBOTIC = /espeak|compact|\b(eddy|flo|grandma|grandpa|grand-mère|grand-père|reed|rocko|sandy|shelley)\b/i

export const isNatural = (voice: Pick<Voice, 'name' | 'voiceURI'>) =>
  NATURAL.test(`${voice.name} ${voice.voiceURI}`)

function quality(voice: Voice): number {
  if (isNatural(voice)) return 2
  return ROBOTIC.test(`${voice.name} ${voice.voiceURI}`) ? 0 : 1
}

/** Les navigateurs n'indiquent pas la qualité d'une voix : on la déduit de son nom. */
export const byQuality = (a: Voice, b: Voice) => quality(b) - quality(a)

/** La voix choisie ne sert que pour sa langue : une voix anglaise ne lit pas du français. */
export function pickVoice<T extends Voice>(voices: T[], lang: Lang, voiceURI: string): T | undefined {
  const usable = voices.filter((v) => matchesLang(v, lang)).sort(byQuality)
  // Une voix en ligne transmet le texte à un tiers : jamais choisie d'office s'il en existe une locale.
  return usable.find((v) => v.voiceURI === voiceURI) ?? usable.find((v) => v.localService) ?? usable[0]
}
