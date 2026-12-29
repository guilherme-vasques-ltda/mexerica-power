import assert from 'node:assert/strict'
import { test } from 'node:test'

import { firstSentence } from './first-sentence.ts'

test('a card keeps the first sentence of a description, in any script', () => {
  for (const [text, first] of [
    ['Gastos e saldos. Precisa do plano Premium. Só leitura.', 'Gastos e saldos.'],
    ['支出と残高。Premium プランが必要です。', '支出と残高。'],
    ['Tasks and projects.', 'Tasks and projects.'],
    [
      'Your Google calendars, Calendly and calendars by link',
      'Your Google calendars, Calendly and calendars by link',
    ],
    ['', ''],
  ])
    assert.equal(firstSentence(text), first)
})
