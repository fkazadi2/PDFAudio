// Vérifie l'app construite dans Chromium. La voix est simulée : ce test contrôle ce qui est lu, pas le son.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { preview } from 'vite'

const { chromium } = createRequire(import.meta.url)('playwright')
// BASE_URL permet de tester un site déjà publié (avec sa barre oblique finale).
const url = process.env.BASE_URL ?? 'http://localhost:4179/'
const server = process.env.BASE_URL ? null : await preview({ preview: { port: 4179, strictPort: true } })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) problems.push(`requête externe : ${r.url()}`)
  })
  await page.addInitScript(() => {
    window.spoken = []
    window.delay = 30
    window.accents = new Set()
    let timer
    // La voix canadienne est la première de la liste, comme sur certains appareils.
    const voices = ['fr-CA', 'fr-BE', 'fr-FR', 'en-US'].map((lang) => ({ lang, name: lang, voiceURI: lang, localService: true }))
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    const fake = {
      getVoices: () => voices, addEventListener() {}, removeEventListener() {},
      cancel: () => clearTimeout(timer),
      speak: (u) => {
        if (!u.text) return
        window.spoken.push(u.text)
        window.accents.add(`${u.voice?.lang}/${u.lang}`)
        timer = setTimeout(() => u.onend?.(), window.delay)
      },
    }
    Object.defineProperty(window, 'speechSynthesis', { value: fake })
  })
  await page.goto(url)

  const open = async (name) => {
    await page.setInputFiles('input[type=file]', `e2e/fixtures/${name}.pdf`)
    // Sans cette attente, on lirait encore le document précédent.
    await page.locator('.name').getByText(`${name}.pdf`, { exact: true }).waitFor()
  }
  const ready = (status) => page.getByRole('status').filter({ hasText: status }).waitFor({ timeout: 90_000 })
  const text = async () => (await page.locator('aside li').allTextContents()).join('\n')
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
  const step = async (name, fn) => { await fn(); console.log('ok -', name) }

  await step('non aplati : texte direct, champ de formulaire compris', async () => {
    await open('non-aplati')
    await ready('non aplati')
    assert.match(await text(), /Rapport annuel\n/)
    assert.match(await text(), /ses dossiers pendant/)
    assert.match(await text(), /Nom du client : Camille Bernard/)
  })
  await step('lecture de toutes les pages, dans l’ordre', async () => {
    await page.getByRole('button', { name: 'Écouter' }).click()
    await page.waitForFunction(() => window.spoken.filter((t) => t.startsWith('Oui')).length === 2)
    await page.getByRole('button', { name: 'Écouter' }).waitFor()
    const spoken = await page.evaluate(() => window.spoken)
    assert.equal(spoken[0], 'Rapport annuel')
    assert.ok(spoken.includes('Deuxième partie'))
    assert.equal(new Set(spoken).size, 8)
    assert.deepEqual(await page.evaluate(() => [...window.accents]), ['fr-FR/fr-FR'])
    const choices = (await page.getByLabel('Voix').locator('option').allTextContents()).join()
    assert.doesNotMatch(choices, /fr-(CA|BE)/)
  })
  await step('aplati (scan de biais) : OCR automatique', async () => {
    await open('aplati')
    await ready('par OCR')
    console.log(await text())
    assert.match(await text(), /Contrat de service/)
    assert.match(await text(), /Mme Durand écoute ses dossiers pendant ses trajets\./)
  })
  await step('pause puis reprise sur la même phrase', async () => {
    await page.evaluate(() => { window.spoken = []; window.delay = 60_000 })
    await page.locator('aside li button').nth(2).click()
    await page.locator('.mark.current').first().waitFor()
    await page.waitForTimeout(500)
    await shot('aplati')
    await page.getByRole('button', { name: 'Pause' }).click()
    await page.getByRole('button', { name: 'Écouter' }).click()
    const spoken = await page.evaluate(() => window.spoken)
    assert.equal(spoken.length, 2)
    assert.equal(spoken[0], spoken[1])
  })
  await step('scan avec tampon de signature en vrai texte : OCR quand même', async () => {
    await page.getByRole('button', { name: 'Page suivante' }).click()
    await ready('par OCR')
    assert.match(await text(), /Conditions de vente/)
    await page.getByRole('button', { name: "Revenir au texte d'origine" }).click()
    await ready('non aplati')
    assert.match(await text(), /^Signé électroniquement/)
  })
  await step('reprise à la dernière page et OCR en cache après rechargement', async () => {
    await page.reload()
    await open('aplati')
    const start = Date.now()
    await ready('par OCR')
    assert.ok(Date.now() - start < 1500, 'le cache OCR doit être utilisé')
    assert.equal(await page.getByTestId('page').textContent(), '2 / 2')
  })
  await step('aplati en tracés vectoriels : OCR automatique', async () => {
    await open('aplati-traces')
    await ready('par OCR')
    assert.match(await text(), /^Texte en tracés\n/)
    assert.match(await text(), /Mme Durand écoute/)
  })
  await step('lettres espacées : phrases entières, pas de lettres épelées', async () => {
    await open('lettres-espacees')
    await ready('par OCR')
    assert.match(await text(), /^La lecture à voix haute aide à comprendre un document long\.\n/)
    assert.match(await text(), /Mme Durand écoute ses dossiers pendant ses trajets\./)
  })
  await step('mise en page : titre espacé, filigrane, liste en ordre, pied de page', async () => {
    await open('mise-en-page')
    await ready('non aplati')
    assert.equal(await text(), [
      'NOTE DE SYNTHÈSE', '01 Chapitre 1', 'Voici les points à retenir dans ce document :',
      '1 Le premier point est simple.', '2 Le second point est important.',
      'Cette conclusion vient après la liste.', 'Elle parle de la sous-traitance et se termine ici.',
    ].join('\n'))
  })
  await step('scan sombre et granuleux', async () => {
    await open('scan-difficile')
    await ready('par OCR')
    assert.match(await text(), /^Page sombre\nLa lecture à voix haute aide à comprendre un document long\.\n/)
    assert.equal(await page.locator('aside li').count(), 6)
  })
  await step('page couchée : redressée puis lue', async () => {
    await page.getByRole('button', { name: 'Page suivante' }).click()
    await ready('par OCR')
    assert.match(await text(), /^Page couchée\nLa lecture à voix haute/)
    await page.waitForFunction(() => { const c = document.querySelector('canvas'); return c.height > c.width })
    await shot('couchee')
  })
  await step('deux colonnes lues l’une après l’autre', async () => {
    await page.getByRole('button', { name: 'Page suivante' }).click()
    await ready('par OCR')
    assert.match(await text(), /Le support reste gratuit pendant toute la durée du contrat\.\nLe second article traite des données personnelles\./)
  })
  await step('fichier invalide : message clair', async () => {
    await page.setInputFiles('input[type=file]', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('non') })
    await page.getByRole('alert').waitFor()
  })
  await page.setViewportSize({ width: 390, height: 800 })
  await open('non-aplati')
  await ready('non aplati')
  await page.waitForTimeout(500)
  await shot('mobile')
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
  await server?.close()
}
