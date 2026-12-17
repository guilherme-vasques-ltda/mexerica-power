import assert from 'node:assert/strict'
import test from 'node:test'

import {
  approvalAction,
  approvalSentence,
  approveButtonText,
  detailsInput,
} from './approval-copy.ts'
import { readCreatedItem } from './created-item.ts'
import { runtimeLabelText } from './runtime-labels.ts'

test('the step title reads as an action inside a sentence and a button', () => {
  assert.equal(
    approvalAction('Conferir Bots para criar lembrete pessoal'),
    'conferir Bots para criar lembrete pessoal',
  )
  assert.equal(approvalAction('PR review'), 'PR review')
  assert.equal(approvalAction('   '), null)
  assert.equal(approvalAction(undefined), null)
  assert.equal(approvalAction('x'.repeat(200))?.length, 60)
  assert.equal(approveButtonText('criar lembrete'), 'Approve: criar lembrete')
  assert.equal(approveButtonText(null), 'Approve once')
  assert.match(approvalSentence('criar lembrete'), /criar lembrete/)
  assert.doesNotMatch(approvalSentence(null), /\{action\}/)
})

test('details never repeat the label and hide an input that only had one', () => {
  assert.equal(detailsInput({ label: 'Conferir Bots' }), undefined)
  assert.deepEqual(detailsInput({ label: 'x', query: 'pão' }), { query: 'pão' })
  assert.deepEqual(detailsInput({ command: 'ls' }), { command: 'ls' })
  assert.equal(detailsInput('text'), 'text')
})

test('a created item is read from the tool result, in any of its shapes', () => {
  const created = {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00', zone: 'America/Sao_Paulo' },
    open: '/teams/t1/personal-tasks',
  }
  const expected = {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00' },
    open: '/teams/t1/personal-tasks',
  }
  const name = 'mcp__nuphos-tools__personal_task_create'

  assert.deepEqual(readCreatedItem(name, { structuredContent: { created } }), expected)
  assert.deepEqual(
    readCreatedItem(name, { content: [{ type: 'text', text: JSON.stringify({ created }) }] }),
    expected,
  )
  assert.deepEqual(readCreatedItem(name, JSON.stringify({ created })), expected)
  assert.equal(readCreatedItem('mcp__nuphos-tools__personal_tasks_list', { created }), null)
  assert.equal(readCreatedItem('create_thread', { created }), null)
  assert.equal(readCreatedItem(name, { created: { ...created, area: 'vault' } }), null)
  assert.deepEqual(readCreatedItem(name, { created: { ...created, open: 'https://evil.test' } }), {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00' },
  })
})

test('runtime sentences are translated; anything else passes as it is', () => {
  assert.equal(runtimeLabelText('Waiting for approval'), 'Waiting for approval')
  assert.equal(runtimeLabelText('The agent declined the request'), 'The Bot declined the request')
  assert.equal(runtimeLabelText('Plan step 2: buy bread'), 'Plan step 2: buy bread')
  assert.equal(runtimeLabelText('toString'), 'toString')
})
