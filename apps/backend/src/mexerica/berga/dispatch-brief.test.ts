import { expect, test } from 'bun:test'

import { config } from '@/config'

import { resultText, stepBrief } from './dispatch-brief'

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

test('a step asked in a live call is told its one exception, only where the server lets a call act', () => {
  const switches = { ...config.mexericaVoice }
  const bot = { title: 'Agenda', instructions: '' }
  const step = { title: 'x', prompt: 'marque o dentista' }

  try {
    Object.assign(config.mexericaVoice, { berga: true, bergaActs: true })
    const typed = stepBrief(bot, step, [])
    const said = stepBrief(bot, step, [], true)

    expect(typed).not.toContain('calendar_create_event')
    expect(said).toContain('calendar_create_event once')
    expect(said).toContain('the server picks the owner’s own calendar')
    expect(said).toContain('never try again or another way')
    // Everything a typed request's step is told is still there.
    for (const part of typed.split('\n\n')) expect(said).toContain(part)
    Object.assign(config.mexericaVoice, { berga: true, bergaActs: false })
    expect(stepBrief(bot, step, [], true)).toBe(typed)
  } finally {
    Object.assign(config.mexericaVoice, switches)
  }
})
