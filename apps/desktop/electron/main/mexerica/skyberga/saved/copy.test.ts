import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../../../../../src/i18n/languages.ts'
import { SAVED_LOCALES } from '../../../../../src/mexerica/skyberga/copy.saved.ts'

import { nameProblem } from './names.ts'
import { readPhrase } from './phrases.ts'
import { readStep } from './read-step.ts'

import type { SavedKey } from '../../../../../src/mexerica/skyberga/copy.saved.ts'

const quoted = (text: string) => /[“„«「]\s?([^“”„«»「」]+?)\s?[”“»」]/u.exec(text)?.[1] ?? ''

test('every sentence the screens teach works as it is written there', () => {
  for (const { code } of LOCALES) {
    const say = (key: SavedKey) => quoted(code === 'en' ? key : SAVED_LOCALES[code][key])
    const phrase = readPhrase(
      say('Ask Skyberga for something and say “save this as good morning”.'),
      code,
    )

    assert.equal(phrase?.kind, 'save', code)
    assert.equal(nameProblem(phrase?.name ?? ''), null, `${code}: ${phrase?.name ?? ''}`)
    for (const [key, app] of [
      ['Say each step like “open Mail”.', 'Mail'],
      ['I did not understand this step. Write it like “open Mail”.', 'Mail'],
      ['New step, like “open Slack”', 'Slack'],
    ] as const)
      assert.deepEqual(readStep(say(key), code), { action: 'open_app', app }, `${code}: ${key}`)
  }
})
