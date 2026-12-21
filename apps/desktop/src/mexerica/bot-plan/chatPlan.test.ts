import assert from 'node:assert/strict'
import test from 'node:test'

import { readBotChatPlan } from './chatPlan.ts'

const steps = [
  { content: 'Ler o contrato', status: 'completed' },
  { content: 'Escrever o resumo', status: 'in_progress' },
]
const FAKE_KEY = `sk-${'a1B2c3D4e5'.repeat(8)}`

test('a live plan gives its steps as the checklist reads them', () => {
  assert.deepEqual(readBotChatPlan({ plan: { state: 'live', items: steps } }), {
    state: 'live',
    items: [
      { text: 'Ler o contrato', status: 'completed' },
      { text: 'Escrever o resumo', status: 'in_progress' },
    ],
  })
})

test('an ended plan needs the post it goes under', () => {
  const plan = { state: 'ended', items: steps }

  assert.equal(readBotChatPlan({ plan }), null)
  assert.equal(readBotChatPlan({ plan: { ...plan, after: '' } }), null)
  assert.equal(readBotChatPlan({ plan: { ...plan, after: 7 } }), null)
  assert.equal(readBotChatPlan({ plan: { ...plan, after: 'post-1' } })?.state, 'ended')
})

test('no plan, an unknown state, an unreadable or an empty list is no plan', () => {
  for (const value of [
    undefined,
    null,
    'plan',
    {},
    { plan: null },
    { plan: { state: 'paused', items: steps } },
    { plan: { state: 'live', items: [] } },
    { plan: { state: 'live', items: [{ content: 'Passo', status: 'mystery' }] } },
    { plan: { state: 'live', items: 'a list' } },
  ])
    assert.equal(readBotChatPlan(value), null)
})

test('a step is masked again here whatever the server sent', () => {
  const plan = readBotChatPlan({
    plan: { state: 'live', items: [{ content: `Usar ${FAKE_KEY} no teste`, status: 'pending' }] },
  })

  assert.ok(plan)
  assert.ok(!JSON.stringify(plan).includes('sk-'))
})
