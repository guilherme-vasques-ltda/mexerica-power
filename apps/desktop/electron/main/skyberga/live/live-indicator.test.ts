// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createV14Fixtures, FIXTURE_NOW } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { LOCALES } from '../../../../src/i18n/languages.ts'

import { LIVE_INDICATOR_COPY } from './live-indicator-copy.ts'
import { liveIndicator } from './live-indicator.ts'

import type { LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'

const { snapshots } = createV14Fixtures(FIXTURE_NOW)
const metered = (snapshot: LiveSnapshot, change: Partial<LiveSnapshot['broadcast']> = {}) =>
  ({
    ...snapshot,
    broadcast: {
      ...snapshot.broadcast,
      liveMs: 65_000,
      spentMicroUsd: 120_000,
      capMicroUsd: 1_000_000,
      ...change,
    },
  }) as LiveSnapshot

test('the menu bar shows nothing unless the microphone or the screen is on the air', () => {
  assert.equal(liveIndicator(null, 'pt-BR'), null)
  for (const name of ['off', 'connecting', 'protected_app'] as const)
    assert.equal(liveIndicator(snapshots[name], 'pt-BR'), null, name)
  assert.equal(
    liveIndicator(metered(snapshots.listening, { micLive: false, screenLive: false }), 'pt-BR'),
    null,
  )
})

test('on the air, it says what goes where, the time, the estimate and Stop', () => {
  const view = liveIndicator(metered(snapshots.listening), 'pt-BR')!

  assert.equal(view.title, '● AO VIVO 01:05')
  assert.match(view.sending, /^Enviando o seu microfone e a sua tela para o Gemini Live$/)
  assert.match(view.meter ?? '', /^01:05 · cerca de .*0,12 de .*1,00$/)
  assert.equal(view.stop, 'Parar o Live')
  const screen = liveIndicator(metered(snapshots.listening, { micLive: false }), 'en')!

  assert.equal(screen.sending, 'Sending your screen to Gemini Live')
  assert.equal(liveIndicator(snapshots.listening, 'en')?.meter, null, 'no made-up estimate')
})

test('the menu bar words exist in every app locale, with the provider named', () => {
  for (const { code } of LOCALES) {
    const words = LIVE_INDICATOR_COPY[code]

    for (const [key, text] of Object.entries(words)) assert.ok(text.trim(), `${code}.${key}`)
    for (const key of ['both', 'mic', 'screen'] as const)
      assert.match(words[key], /\{provider\}/, `${code}.${key}`)
    assert.match(words.meter, /\{time\}.*\{spent\}.*\{cap\}|\{time\}/, code)
    assert.ok(liveIndicator(metered(snapshots.speaking), code), code)
  }
})
