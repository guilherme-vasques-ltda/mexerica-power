import { expect, test } from 'bun:test'

import { resultText } from './dispatch-brief'

import type { BergaRequestDoc } from './dispatch-store'

const doc = {
  _id: 'request',
  title: 'Weekly report',
  status: 'done',
  steps: [{ botId: 'bot-gone', title: 'Draft', status: 'done', sessionId: 'task', prepared: true }],
} as unknown as BergaRequestDoc

test('a Bot that can no longer be named is reported as a Bot, never by its id', () => {
  const text = resultText(doc, new Map())

  expect(text).toContain('"bot":"Bot"')
  expect(text).not.toContain('bot-gone')
})

test('a Bot is reported by its name', () => {
  expect(resultText(doc, new Map([['bot-gone', 'Vendas']]))).toContain('"bot":"Vendas"')
})
