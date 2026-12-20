import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pickerBots } from './picker.ts'

test('the picker offers the Berga first when it works as a Bot, and only then', () => {
  const bots = [
    { sessionId: 'bot-1', title: 'Inbox' },
    { sessionId: 'bot-2', title: 'Agenda' },
  ]

  assert.deepEqual(pickerBots(bots, undefined), bots, 'no Berga as a Bot: only the Bots')
  assert.deepEqual(
    pickerBots(bots, 'berga-1').map((b) => [b.sessionId, b.title]),
    [
      ['berga-1', 'Berga'],
      ['bot-1', 'Inbox'],
      ['bot-2', 'Agenda'],
    ],
  )
  assert.deepEqual(
    pickerBots([{ sessionId: 'berga-1', title: 'Berga' }, ...bots], 'berga-1').length,
    3,
    'never twice',
  )
  assert.deepEqual(pickerBots([], 'berga-1'), [{ sessionId: 'berga-1', title: 'Berga' }])
})
