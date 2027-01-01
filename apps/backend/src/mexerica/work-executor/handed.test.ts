// A turn another run carries to its end is recorded from there.
import { expect, test } from 'bun:test'

import { observeAutonomousUpdates } from '@/lib/claude-code-preview/autonomous-session-observer'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { RunHandoff } from '@/lib/lifecycle'

import { loseHandedTurn, trackHandedTurn } from './handed'
import { agent, report, turn, useTurnDoubles } from './testing/turn-harness'

import type { Run } from './testing/turn-harness'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

useTurnDoubles()

/** The session that carries the handed-over turn on, and the frames its runtime sends. */
function takeOver() {
  let deliver!: (update: unknown) => void
  const session = {
    conversationId: 'session',
    teamId: 'team',
    turnKey: agent.handed!.key,
    openabSessionId: 'inner',
    client: {
      onSessionPermission: () => () => {},
      onSessionUpdate: (_: string, listener: (update: unknown) => void) => {
        deliver = listener

        return () => {}
      },
    },
  } as unknown as TeamSession

  observeAutonomousUpdates(session)

  return { session, deliver: (update: unknown) => deliver(update) }
}

const idle = (lastOutcome: unknown) => ({
  kind: 'status',
  status: 'idle',
  runtimeSnapshot: { lastOutcome },
})

async function handOn(reason: 'connection' | 'shutdown') {
  let run: Run
  let startedBy = 0
  const before = agent.written.length

  agent.usage = []
  agent.during = (args) => {
    startedBy = Date.now()
    ;(args as { onAgentUpdate: (update: unknown) => void }).onAgentUpdate({
      kind: 'turn-usage',
      ...report('model-first-1'),
    })
    if (reason === 'connection') throw new OpenAbConnectionLostError('socket closed', true)
    run.abortController.abort(new RunHandoff('shutdown'))

    return new Promise(() => {})
  }
  await turn({}, (value) => {
    run = value
  })
  expect(agent.written).toHaveLength(before)

  return startedBy
}

for (const reason of ['connection', 'shutdown'] as const)
  test(`a turn handed on by a ${reason} is recorded where it ends`, async () => {
    const startedBy = await handOn(reason)
    const { deliver } = takeOver()

    deliver({ kind: 'agent', update: { kind: 'turn-usage', ...report('model-later-1') } })
    deliver(idle({ stopReason: 'end_turn' }))
    await Bun.sleep(5)

    expect(agent.written).toMatchObject([
      {
        ended: 'normal',
        runtimeId: 'r1',
        models: ['model-first-1', 'model-later-1'],
        modelSource: 'configured',
      },
    ])
    expect(agent.written[0]!.startedAt.getTime()).toBeLessThanOrEqual(startedBy)
    expect(agent.handed).toBeUndefined()
  })

test('a handed-on turn that failed or was stopped says so', async () => {
  for (const outcome of [{ error: { message: 'gone' } }, { stopReason: 'cancelled' }]) {
    await handOn('connection')
    takeOver().deliver(idle(outcome))
    await Bun.sleep(5)
  }

  expect(agent.written.map(({ ended }) => ended)).toEqual(['failed', 'interrupted'])
})

test('a turn the session cannot get back to is interrupted until a run sees it end', async () => {
  await handOn('connection')
  const { session, deliver } = takeOver()

  loseHandedTurn(session)
  await Bun.sleep(5)
  deliver(idle({ stopReason: 'end_turn' }))
  await Bun.sleep(5)

  expect(agent.written.map(({ ended }) => ended)).toEqual(['interrupted', 'normal'])
})

test('only an agent that is gone or a reattach that gave up loses the turn', async () => {
  const lossOf = async (outcome: () => Promise<boolean>, innerSessionLost?: boolean) => {
    await handOn('connection')
    const { session } = takeOver()
    const before = agent.written.length

    void trackHandedTurn(Object.assign(session, { innerSessionLost }), outcome()).catch(() => {})
    await Bun.sleep(5)

    return agent.written.length - before
  }

  expect(await lossOf(() => Promise.resolve(false))).toBe(0)
  expect(await lossOf(() => Promise.resolve(true))).toBe(0)
  expect(await lossOf(() => Promise.resolve(true), true)).toBe(1)
  expect(await lossOf(() => Promise.reject(new Error('gave up')))).toBe(1)
})

test('a session that comes back idle with no outcome says nothing about the turn', async () => {
  await handOn('connection')
  const { session, deliver } = takeOver()

  loseHandedTurn(session)
  await Bun.sleep(5)
  deliver(idle(null))
  await Bun.sleep(5)

  expect(agent.written.map(({ ended }) => ended)).toEqual(['interrupted'])
  expect(agent.handed).toBeDefined()
})

test('a background completion with no outcome does not settle the turn', async () => {
  await handOn('connection')
  const { deliver } = takeOver()

  deliver({ kind: 'complete', origin: { kind: 'async-task' } })
  await Bun.sleep(5)
  expect(agent.written).toEqual([])
  deliver(idle({ error: { message: 'gone' } }))
  await Bun.sleep(5)

  expect(agent.written.map(({ ended }) => ended)).toEqual(['failed'])
})
