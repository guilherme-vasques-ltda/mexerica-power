// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  readStep,
  STEP_LOCALES,
  stepText,
} from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { LOCALES } from '../../../../../src/i18n/languages.ts'
import { instantStep } from './recorder.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const STEPS: SavedStep[] = [
  { action: 'open_app', app: 'Mail' },
  { action: 'open_url', url: 'https://example.com/' },
  { action: 'open_url', url: 'http://example.com/docs/' },
  { action: 'keys', keys: 'cmd+t' },
  { action: 'menu', menu: 'File > New' },
  { action: 'window_scroll', direction: 'down', amount: 6 },
  { action: 'window_scroll', direction: 'up', amount: 2 },
  { action: 'scroll', role: 'AXScrollArea', label: 'Inbox', direction: 'down', amount: 4 },
  { action: 'scroll', role: 'AXScrollArea', label: 'Inbox', direction: 'up', amount: 4 },
  { action: 'click', role: 'AXButton', label: 'Sales' },
  { action: 'double_click', role: 'AXButton', label: 'Sales' },
  { action: 'right_click', role: 'AXButton', label: 'Sales' },
  { action: 'type', role: 'AXTextField', label: 'Name', text: 'Good morning, team!' },
  { action: 'type', role: 'AXTextArea', text: 'Good morning' },
  { action: 'volume', change: 'up' },
  { action: 'volume', change: 'down' },
  { action: 'volume', change: 'mute' },
  { action: 'volume', change: 'unmute' },
]
/** Steps whose sentence says everything: they may be written by hand. */
const WRITTEN_ALONE = new Set(['open_app', 'open_url', 'keys', 'menu', 'window_scroll', 'volume'])

test('every language of the app has its step words', () => {
  assert.deepEqual([...STEP_LOCALES].sort(), LOCALES.map(({ code }) => code).sort())
})

test('each step reads back from its own sentence, in every language', () => {
  for (const locale of STEP_LOCALES)
    for (const step of STEPS) {
      const sentence = stepText(step, locale)

      assert.deepEqual(readStep(sentence, step), step, `${locale}: ${sentence}`)
    }
})

test('no language reads the sentence of another as a different step', () => {
  for (const locale of STEP_LOCALES)
    for (const step of STEPS) {
      const sentence = stepText(step, locale)
      // A changed amount or field keeps the shortcut out, so the templates do the reading.
      const read = readStep(`${sentence}.`, step, () => null)

      assert.equal(read?.action, step.action, `${locale}: ${sentence}`)
      const alone = readStep(`${sentence}.`)
      const expected = WRITTEN_ALONE.has(step.action)
        ? step.action
        : step.action === 'type' && !step.label
          ? 'type'
          : undefined

      assert.equal(alone?.action, expected, `alone ${locale}: ${sentence}`)
    }
})

test('a rewritten sentence keeps the role that stood there, and needs one', () => {
  const was: SavedStep = { action: 'click', role: 'AXLink', label: 'Sales' }

  assert.deepEqual(readStep('Clicar em Compras', was), { ...was, label: 'Compras' })
  assert.equal(readStep('Clicar em Compras'), null)
  assert.equal(readStep('Faça um café'), null)
})

test('what the templates do not read is read as an instant command', () => {
  const fallback = (text: string) => {
    const step = instantStep(text)

    return typeof step === 'string' ? null : step
  }

  assert.deepEqual(readStep('aumenta o volume', undefined, fallback), {
    action: 'volume',
    change: 'up',
  })
})
