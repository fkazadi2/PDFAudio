import { expect, test } from 'vitest'
import { pickVoice } from './voices'

const voice = (lang: string, voiceURI = lang, localService = true) => ({ lang, name: voiceURI, voiceURI, localService })

test('ne lit le français qu’avec une voix de France', () => {
  const others = [voice('fr-CA'), voice('fr-BE'), voice('fr-CH'), voice('en-US')]
  expect(pickVoice([...others, voice('fr-FR', 'x')], 'fr', '')?.voiceURI).toBe('x')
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

test('préfère les voix naturelles et évite les robotiques', () => {
  const voices = ['Eddy (Français)', 'eSpeak French', 'Thomas', 'Audrey (Premium)'].map((n) => voice('fr-FR', n))
  expect(pickVoice(voices, 'fr', '')?.name).toBe('Audrey (Premium)')
  expect(pickVoice(voices.slice(0, 3), 'fr', '')?.name).toBe('Thomas')
  expect(pickVoice([voice('fr-FR', 'Denise Online (Natural)', false), voices[2]], 'fr', '')?.name).toBe('Thomas')
})

test('n’utilise une voix en ligne que si elle est choisie', () => {
  const voices = [voice('fr-FR', 'en ligne', false)]
  expect(pickVoice(voices, 'fr', '')).toBeUndefined()
  expect(pickVoice(voices, 'fr', 'en ligne')?.voiceURI).toBe('en ligne')
})
