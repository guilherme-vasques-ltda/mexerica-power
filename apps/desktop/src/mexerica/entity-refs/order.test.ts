import assert from 'node:assert/strict'
import { test } from 'node:test'

import { orderEntities, waitsOnViewer } from './order.ts'

import type { EntityRef, ResolvedEntityRef } from '../../api/entity-ref-types.ts'

const now = new Date(2030, 0, 10, 12).getTime()
const seen = (ref: EntityRef, fields: Record<string, unknown>) =>
  ({ ...ref, accessible: true, title: ref.id, target: {}, ...fields }) as ResolvedEntityRef

test('open questions come first, then overdue to-dos, then the rest in the Bot’s order', () => {
  const refs: EntityRef[] = [
    { kind: 'todo', id: 'done' },
    { kind: 'trigger', id: 'digest' },
    { kind: 'todo', id: 'late' },
    { kind: 'decision', id: 'answered' },
    { kind: 'decision', id: 'ask-1' },
    { kind: 'thread', id: 'bot' },
    { kind: 'decision', id: 'ask-2' },
  ]
  const resolved = [
    seen(refs[0], { status: 'done' }),
    seen(refs[1], { status: 'active' }),
    seen(refs[2], { status: 'open', dueAt: new Date(2030, 0, 9).toISOString() }),
    seen(refs[3], { status: 'answered' }),
    seen(refs[4], { status: 'pending' }),
    seen(refs[5], { status: 'idle', bot: true }),
    seen(refs[6], { status: 'pending' }),
  ]

  assert.deepEqual(
    orderEntities(refs, resolved, now).map((ref) => ref.id),
    ['ask-1', 'ask-2', 'late', 'done', 'digest', 'answered', 'bot'],
  )
})

test('a question the viewer cannot see, or one snoozed, waits on no one here', () => {
  const ask = { kind: 'decision', id: 'a' } as const

  assert.equal(waitsOnViewer({ ...ask, accessible: false }), false)
  assert.equal(waitsOnViewer(seen(ask, { status: 'snoozed' })), false)
  assert.equal(waitsOnViewer(seen(ask, { status: 'pending' })), true)
  assert.equal(waitsOnViewer(undefined), false)
})
