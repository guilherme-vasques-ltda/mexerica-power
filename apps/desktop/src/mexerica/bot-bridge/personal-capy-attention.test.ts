import assert from 'node:assert/strict'
import { test } from 'node:test'

import { captainAttention } from './personal-capy-attention.ts'

import type { Reason } from './personal-capy-failure.ts'

const waiting = { status: 'waiting' as const, needsYou: false }
const task = (status: 'working' | 'waiting' | 'idle', needsYou?: boolean) => ({ status, needsYou })

test('counts the crew tasks that need the person and drops a resolved one', () => {
  const crew = [task('waiting', true), task('waiting', true)]

  assert.deepEqual(captainAttention({ ...waiting, crewNeedsYou: 2 }, crew), {
    kind: 'crew-person',
    count: 2,
  })
  assert.deepEqual(
    captainAttention({ ...waiting, crewNeedsYou: 2 }, [crew[0]!, task('waiting', false)]),
    { kind: 'crew-person', count: 2 },
  )
  assert.deepEqual(captainAttention(waiting, [crew[0]!, task('waiting', false)]), {
    kind: 'crew-person',
    count: 1,
  })
  assert.deepEqual(captainAttention({ ...waiting, crewNeedsYou: 3 }), {
    kind: 'crew-person',
    count: 3,
  })
})

test('says it waits for its tasks only when the crew was read and needsYou is explicitly false', () => {
  assert.deepEqual(captainAttention(waiting, [task('working', false)]), { kind: 'crew' })
  assert.deepEqual(captainAttention(waiting, [task('idle')]), {
    kind: 'status',
    status: 'waiting',
  })
  assert.deepEqual(captainAttention(waiting), { kind: 'status', status: 'waiting' })
  assert.deepEqual(captainAttention({ status: 'waiting' }, [task('working')]), {
    kind: 'status',
    status: 'waiting',
  })
})

test('the person comes before the crew, and working before the plain status', () => {
  const captain = { status: 'working' as const, needsYou: true, crewNeedsYou: 1 }

  assert.deepEqual(captainAttention(captain, [task('waiting', true)]), { kind: 'person' })
  assert.deepEqual(captainAttention({ status: 'working' }), { kind: 'working' })
  assert.deepEqual(captainAttention({ status: 'failed' }), { kind: 'status', status: 'failed' })
})

test('a failed or refused last read claims nobody', () => {
  const captain = { status: 'waiting' as const, needsYou: true }
  const health = (failure?: Reason) => captainAttention(captain, [], { lastSuccessAt: 1, failure })

  for (const reason of ['rate_limited', 'unreachable', 'server_unreachable'] as const)
    assert.deepEqual(health(reason), { kind: 'stale' })
  for (const reason of ['key_refused', 'no_access', 'captain_gone', 'connection_changed'] as const)
    assert.deepEqual(health(reason), { kind: 'no-access' })
  assert.deepEqual(health(), { kind: 'person' })
  assert.deepEqual(captainAttention(captain, [], { failed: true }), { kind: 'stale' })
})
