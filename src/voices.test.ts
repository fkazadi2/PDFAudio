import { expect, test } from 'vitest'
import { pickVoice } from './voices'

const voice = (lang: string, voiceURI = lang, localService = true) => ({ lang, voiceURI, localService })

test('ne lit le français qu’avec une voix de France', () => {
  const others = [voice('fr-CA'), voice('fr-BE'), voice('fr-CH'), voice('en-US')]
  expect(pickVoice([...others, voice('fr-FR', 'x', false)], 'fr', '')?.voiceURI).toBe('x')
  expect(pickVoice([...others, voice('fr_FR')], 'fr', '')?.lang).toBe('fr_FR')
  expect(pickVoice(others, 'fr', '')).toBeUndefined()
  expect(pickVoice([...others, voice('fr-FR')], 'fr', 'fr-CA')?.lang).toBe('fr-FR')
})

test('respecte la voix choisie, seulement pour sa langue', () => {
  const voices = [voice('fr-FR', 'a'), voice('fr-FR', 'b'), voice('en-GB', 'c')]
  expect(pickVoice(voices, 'fr', 'b')?.voiceURI).toBe('b')
  expect(pickVoice(voices, 'fr', 'c')?.voiceURI).toBe('a')
  expect(pickVoice(voices, 'en', 'b')?.voiceURI).toBe('c')
})
