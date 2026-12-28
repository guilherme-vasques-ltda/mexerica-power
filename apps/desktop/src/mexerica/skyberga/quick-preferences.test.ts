// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  DEFAULT_QUICK_SETTINGS,
  wordsOf,
  DEFAULT_WAKE_WORD,
  effectiveQuickSettings,
  isQuickPatch,
  isWakeWord,
  readQuickSettings,
  validQuickPatch,
} from './quick-preferences.ts'

test('Quick, Bot ink and local instant commands are on by default without enabling future capabilities', () => {
  assert.equal(DEFAULT_QUICK_SETTINGS.enabled, true)
  assert.equal(DEFAULT_QUICK_SETTINGS.ink, true)
  assert.equal(DEFAULT_QUICK_SETTINGS.instant, true)
  assert.equal(DEFAULT_QUICK_SETTINGS.instantInShow, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.voiceLocalOnly, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.voiceContinuous, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.verify, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.verifyRetryOnce, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.flow, false)
  assert.equal(DEFAULT_QUICK_SETTINGS.wakeWord, DEFAULT_WAKE_WORD)
})

test('master Skyberga switch and Quick parent switch override all child flags', () => {
  const allOn = {
    enabled: true,
    ink: true,
    instant: true,
    instantInShow: true,
    voiceLocalOnly: true,
    voiceContinuous: true,
    wakeWord: 'skyberga',
    verify: true,
    verifyRetryOnce: true,
    flow: true,
  }

  // Master switch off disables every Quick capability.
  const masterOff = effectiveQuickSettings({ enabled: false, quick: allOn })

  assert.equal(masterOff.enabled, false)
  assert.equal(masterOff.ink, false)
  assert.equal(masterOff.instant, false)
  assert.equal(masterOff.instantInShow, false)
  assert.equal(masterOff.voiceLocalOnly, false)
  assert.equal(masterOff.voiceContinuous, false)
  assert.equal(masterOff.verify, false)
  assert.equal(masterOff.verifyRetryOnce, false)
  assert.equal(masterOff.flow, false)

  // Quick parent switch off disables every child capability even when master is on.
  const quickOff = effectiveQuickSettings({ enabled: true, quick: { ...allOn, enabled: false } })

  assert.equal(quickOff.enabled, false)
  assert.equal(quickOff.ink, false)
  assert.equal(quickOff.instant, false)
  assert.equal(quickOff.verify, false)

  // Dependent child flags require their parent feature flag.
  const deps = effectiveQuickSettings({
    enabled: true,
    quick: { ...allOn, instant: false, verify: false },
  })

  assert.equal(deps.enabled, true)
  assert.equal(deps.ink, true)
  assert.equal(deps.instant, false)
  assert.equal(deps.instantInShow, false)
  assert.equal(deps.verify, false)
  assert.equal(deps.verifyRetryOnce, false)
})

test('readQuickSettings and isQuickPatch reject unknown keys, wrong types and invalid wake words', () => {
  assert.deepEqual(readQuickSettings({}), DEFAULT_QUICK_SETTINGS)
  assert.equal(readQuickSettings({ enabled: true, extra: 1 }), null)
  assert.equal(readQuickSettings({ ink: 'yes' }), null)
  assert.equal(readQuickSettings({ wakeWord: '<script>' }), null)
  assert.equal(readQuickSettings({ wakeWord: 'a' }), null)
  assert.equal(readQuickSettings({ wakeWord: ' skyberga ' }), null)
  assert.equal(isWakeWord('skyberga'), true)
  assert.equal(isWakeWord('olá skyberga'), true)
  assert.equal(isWakeWord(''), false)
  assert.equal(isQuickPatch({}), false)
  assert.equal(isQuickPatch({ enabled: true, ink: true }), true)
  assert.equal(validQuickPatch({ enabled: true }), true)
  assert.equal(validQuickPatch({ quick: { ink: true } }), true)
  assert.equal(validQuickPatch({ quick: { bogus: true } }), false)
})

test('the owner can turn instant commands off and the choice is kept', () => {
  const off = readQuickSettings({ instant: false })

  assert.ok(off)
  assert.equal(off.instant, false)
  assert.equal(off.enabled, true)
  assert.equal(effectiveQuickSettings({ enabled: true, quick: off }).instant, false)
  assert.equal(readQuickSettings({})?.instant, true)
})

test('the word list takes what the person typed and keeps only words', () => {
  assert.deepEqual(wordsOf(' Mexerica,  Zé  do Pão;Mexerica\n<b>, , Titanos'), [
    'Mexerica',
    'Zé do Pão',
    'Titanos',
  ])
  assert.deepEqual(wordsOf(''), [])
  assert.equal(wordsOf(Array.from({ length: 80 }, (_, i) => `n${String(i)}`).join()).length, 50)
  assert.equal(isQuickPatch({ words: [] }), true)
  assert.equal(isQuickPatch({ words: ['Mexerica'] }), true)
  for (const words of ['Mexerica', [1], ['<b>'], ['a'.repeat(41)], Array(51).fill('a')])
    assert.equal(isQuickPatch({ words }), false)
  const quick = readQuickSettings({ words: ['Mexerica'] })

  assert.ok(quick)
  assert.deepEqual(effectiveQuickSettings({ enabled: true, quick }).words, ['Mexerica'])
})
