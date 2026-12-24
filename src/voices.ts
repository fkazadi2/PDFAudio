import type { Lang } from './text'

type Voice = Pick<SpeechSynthesisVoice, 'lang' | 'voiceURI' | 'localService'>

/** Français de France uniquement (jamais fr-CA, fr-BE, fr-CH…). Android écrit parfois « fr_FR ». */
export function matchesLang(voice: Pick<Voice, 'lang'>, lang: Lang): boolean {
  const tag = voice.lang.replace('_', '-').toLowerCase()
  return lang === 'fr' ? tag === 'fr-fr' || tag === 'fr' : tag === 'en' || tag.startsWith('en-')
}

/** La voix choisie ne sert que pour sa langue : une voix anglaise ne lit pas du français. */
export function pickVoice<T extends Voice>(voices: T[], lang: Lang, voiceURI: string): T | undefined {
  const usable = voices.filter((v) => matchesLang(v, lang))
  return usable.find((v) => v.voiceURI === voiceURI) ?? usable.find((v) => v.localService) ?? usable[0]
}
