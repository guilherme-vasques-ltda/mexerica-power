import assert from 'node:assert/strict'
import test from 'node:test'

import { nextOccurrencesAfter } from '../../views/triggers/calendar/occurrences.ts'

import { dedupeKeys, newAutomationInput, slotCron, slotStart } from './newAutomation.ts'

const tuesday = { day: new Date(2026, 11, 22), hour: 9, minute: 0 }
const draft = {
  name: ' Resumo ',
  instructions: ' Leia os pedidos. ',
  sessionId: 'bot-1',
  expression: '0 9 * * 2',
  zone: 'America/Sao_Paulo',
}
const now = new Date('2026-12-22T15:00:00Z')

test('a Tuesday at 9 becomes the right schedule in each of the three choices', () => {
  assert.equal(slotCron(tuesday, 'week'), '0 9 * * 2')
  assert.equal(slotCron(tuesday, 'weekdays'), '0 9 * * 1-5')
  assert.equal(slotCron(tuesday, 'day'), '0 9 * * *')
  assert.equal(slotCron({ ...tuesday, minute: 30 }, 'week'), '30 9 * * 2')
  assert.equal(slotCron({ ...tuesday, day: new Date(2026, 11, 27) }, 'week'), '0 9 * * 0')
  assert.equal(slotStart(tuesday).getTime(), new Date(2026, 11, 22, 9).getTime())
})

test('the hour stays the one picked across a change of the clocks', () => {
  const zone = 'America/New_York'
  const runs = nextOccurrencesAfter('0 9 * * 0', new Date('2027-03-01T00:00:00Z'), 2, zone)

  assert.deepEqual(
    runs.map((run) => run.toISOString()),
    ['2027-03-07T14:00:00.000Z', '2027-03-14T13:00:00.000Z'],
  )
})

test('the form sends trimmed text and says what is missing, one thing at a time', () => {
  assert.deepEqual(newAutomationInput(draft, now), {
    input: {
      triggerType: 'cron',
      name: 'Resumo',
      messageTemplate: 'Leia os pedidos.',
      targetSessionId: 'bot-1',
      cronExpression: '0 9 * * 2',
      timeZone: 'America/Sao_Paulo',
    },
  })
  for (const [patch, problem] of [
    [{ name: ' ' }, 'name'],
    [{ instructions: '' }, 'instructions'],
    [{ sessionId: '' }, 'conversation'],
    [{ expression: 'nope' }, 'schedule'],
  ] as const)
    assert.deepEqual(newAutomationInput({ ...draft, ...patch }, now), { problem })
})

test('the same form keeps its key and a changed form gets another', () => {
  const ids = ['1', '2']
  const keyOf = dedupeKeys(() => ids.shift() ?? 'none')
  const { input } = newAutomationInput(draft, now)

  assert.ok(input)
  assert.equal(keyOf(input), 'calendar:1')
  assert.equal(keyOf({ ...input }), 'calendar:1')
  assert.equal(keyOf({ ...input, name: 'Outro' }), 'calendar:2')
})
