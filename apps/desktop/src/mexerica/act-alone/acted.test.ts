import assert from 'node:assert/strict'
import test from 'node:test'

import { foldedTurnLayout, segmentParts } from '../../components/agent/panel/toolRuns.ts'
import { filterPartsForDetail } from '../activity-detail/filter.ts'
import { bergaRequest } from '../berga/request.ts'
import { parseHistory } from '../berga/history/parse-history.ts'
import { readCreatedItem } from '../chat/created-item.ts'

import { isActedPart, readActed } from './acted.ts'

import type { Part } from '../../components/agent/panel/parts.ts'

const id = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
const changes = [{ field: 'title', from: 'Orçamento', to: 'Orçamento de junho' }]
const acted = { id, teamId: 't1', kind: 'rename', title: 'Orçamento de junho', changes }
const RENAME = 'mcp__nuphos-tools__rename_conversation'
const NOTE = 'mcp__nuphos-tools__personal_note_update'
const part = (toolName: string, output: unknown): Part => ({
  type: 'tool',
  toolCallId: toolName,
  toolName,
  state: 'output-available',
  output,
})

test('a rename reads as one line, however the result arrived', () => {
  const line = { id, teamId: 't1', kind: 'rename', title: acted.title, change: changes[0] }

  for (const output of [
    { ok: true, acted },
    { structuredContent: { acted } },
    { content: [{ type: 'text', text: JSON.stringify({ acted }) }] },
  ])
    assert.deepEqual(readActed(RENAME, output), line)
})

test('an older server, another tool or a broken action stays a plain step', () => {
  assert.equal(readActed(RENAME, { ok: true, title: 'x' }), null)
  assert.equal(readActed('mcp__other__fetch', { acted }), null)
  for (const broken of [{ id: '../alone' }, { teamId: '' }, { kind: 'send' }, { changes: [] }])
    assert.equal(readActed(RENAME, { acted: { ...acted, ...broken } }), null)
})

test('a saved note carries what it replaced and the action that undoes it', () => {
  const updated = { area: 'notes', title: 'Decisão', open: '/teams/t1/notes' }
  const read = (extra: object) => readCreatedItem(NOTE, { updated: { ...updated, ...extra } })

  assert.deepEqual(read({ acted: { id, teamId: 't1' }, changes }), {
    ...updated,
    updated: true,
    acted: { id, teamId: 't1' },
    changes,
  })
  assert.equal(read({ acted: { id: 'x', teamId: 't1' } })?.acted, undefined)
})

test('an edited task carries its undo; an older server without one stays a plain step', () => {
  const TASK = 'mcp__nuphos-tools__personal_task_update'
  const edited = { area: 'tasks', title: 'Aluguel', open: '/teams/t1/personal-tasks', changes }
  const kept = { id, teamId: 't1' }

  assert.deepEqual(readCreatedItem(TASK, { edited: { ...edited, acted: kept } }), {
    ...edited,
    updated: true,
    acted: kept,
  })
  assert.equal(isActedPart(part(TASK, { edited: { ...edited, acted: kept } })), true)
  assert.equal(isActedPart(part(TASK, { edited })), false)
  assert.equal(readCreatedItem(TASK, { unchanged: edited }), null)
})

test('what was done without asking is never folded away or hidden', () => {
  const parts: Part[] = [
    part('bash', 'ok'),
    part(RENAME, { acted }),
    part(NOTE, { updated: { area: 'notes', title: 'x', acted } }),
    part(RENAME, { ok: true }),
    { type: 'text', text: 'Done.' },
  ]

  assert.deepEqual(parts.map(isActedPart), [false, true, true, false, false])
  assert.deepEqual(foldedTurnLayout(parts, 0, 4), { planIndices: [1, 2], foldHasWork: true })
  assert.deepEqual(segmentParts(parts, 0, 3), [
    { kind: 'toolRun', indices: [0] },
    { kind: 'part', index: 1 },
    { kind: 'part', index: 2 },
  ])
  for (const level of ['hide-successful', 'hide-technical', 'zen'] as const)
    assert.deepEqual(
      filterPartsForDetail(parts, level, { streaming: false }).visible.filter((i) => i < 4),
      [1, 2],
    )
})

test('main sends only a known choice and a real action id', () => {
  const send = (op: object) => bergaRequest('t1', op as never)

  assert.deepEqual(send({ kind: 'alone' }), { method: 'GET', path: '/teams/t1/berga/alone' })
  assert.deepEqual(send({ kind: 'setAlone', change: { off: true, userId: 'x' } }), {
    method: 'PUT',
    path: '/teams/t1/berga/alone',
    body: { off: true },
  })
  assert.deepEqual(
    send({ kind: 'setAlone', change: { kind: 'note', ask: true, teamId: 'x' } }).body,
    { kind: 'note', ask: true },
  )
  assert.deepEqual(send({ kind: 'undoAction', id }), {
    method: 'POST',
    path: `/teams/t1/berga/actions/${id}/undo`,
    body: {},
  })
  assert.equal(send({ kind: 'action', id }).path, `/teams/t1/berga/actions/${id}`)
  for (const change of [undefined, {}, { kind: 'send', ask: false }, { kind: 'note', ask: 'no' }])
    assert.throws(() => send({ kind: 'setAlone', change }))
  for (const bad of [undefined, '', '../alone', `${id}/undo`])
    assert.throws(() => send({ kind: 'undoAction', id: bad }))
})

test('the history reads a change, and what a newer server adds is dropped', () => {
  const entry = {
    id: `change:${id}`,
    at: '2026-12-22T12:00:00.000Z',
    kind: 'change',
    outcome: 'done',
    title: 'Ana Souza',
    subject: 'person',
    changes,
    undoId: id,
  }
  const [read, unknown] = parseHistory({
    entries: [entry, { ...entry, subject: 'invoice', outcome: 'undone', undoId: undefined }],
    retentionDays: { change: 30 },
  }).entries

  assert.deepEqual(read, entry)
  assert.equal(unknown?.subject, undefined)
  assert.equal(unknown?.outcome, 'undone')
})
