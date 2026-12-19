// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../i18n/loadAllLocalesForTest.ts'

// The locale is read once at load, so pick Japanese before the first import.
Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'ja' },
})
const MESSAGES = loadAllLocalesForTest()
const { sourceText, t } = await import('../i18n/index.ts')
const { BRAND_NAME, brandText } = await import('./brand.ts')

test('the product word becomes the brand name', () => {
  assert.equal(BRAND_NAME, 'Mexerica')
  assert.equal(brandText('Send to Nuphos'), 'Send to Mexerica')
  assert.equal(brandText('Nuphos will change “{screen}”.'), 'Mexerica will change “{screen}”.')
})

test('names that only contain the word are left alone', () => {
  for (const kept of [
    'nuphos-agent.log',
    'NuphosDashboard',
    'https://nuphos.ai/teams/',
    'NUPHOS_API_URL',
  ])
    assert.equal(brandText(kept), kept)
})

test('a translation shows the brand name and keeps its own wording', () => {
  const key = 'Send to Nuphos'
  const translated = MESSAGES.ja[key]

  assert.ok(translated, 'the Japanese locale translates this key')
  const shown = t(key)

  assert.equal(shown, translated.replace('Nuphos', 'Mexerica'))
  assert.ok(!shown.includes('Nuphos'))
})

test('text a person typed is not rewritten', () => {
  assert.ok(t('Failed to remove {name}', { name: 'Nuphos' }).includes('Nuphos'))
})

test('error reports carry the English text with the brand name', () => {
  assert.equal(sourceText(t('Send to Nuphos')), 'Send to Mexerica')
})

test('the disabled build keeps the original OpenCode branding', () => {
  assert.equal(brandText('OpenCode providers', false), 'Mexerica Engine providers')
  assert.equal(brandText('OpenCode Zen', false), 'Mexerica Engine')
  assert.equal(brandText('OpenCode/Big Pickle', false), 'OpenCode/Big Pickle')
})

test('external programs keep their names alongside the included engine', () => {
  assert.equal(brandText('OpenCode or Mexerica Engine', true), 'OpenCode or Mexerica Engine')
  assert.equal(
    brandText('Opens OpenCode’s sign-in on {box}.', true),
    'Opens OpenCode’s sign-in on {box}.',
  )
  assert.equal(brandText('OpenCode providers'), 'OpenCode providers')
  assert.equal(brandText('OpenCode Zen'), 'OpenCode Zen')
  assert.equal(brandText('OpenCode/Big Pickle', true), 'OpenCode/Big Pickle')
})

test('terminal commands that have a Mexerica twin show it; the wire ones stay', () => {
  assert.equal(brandText('Run “nuphos update” on it.'), 'Run “mexerica update” on it.')
  assert.equal(brandText('as with `nuphos vault enroll`'), 'as with `mexerica vault enroll`')
  assert.equal(brandText('Exécutez « nuphos update »'), 'Exécutez « mexerica update »')
  assert.equal(brandText('「nuphos update」'), '「mexerica update」')
  assert.equal(brandText('use /nuphos enable'), 'use /nuphos enable')
})

test('the own-server login offers the Mexerica cloud in every language', () => {
  for (const messages of [{} as Record<string, string>, ...Object.values(MESSAGES)]) {
    const shown = brandText(messages['Use Nuphos Cloud'] ?? 'Use Nuphos Cloud')

    assert.match(shown, /Mexerica Cloud/)
    assert.doesNotMatch(shown, /Nuphos/)
  }
})
