import { beforeEach, expect, test } from 'bun:test'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { LOCAL_TURN_DISCONNECT_NOTICE } from '@/mexerica/local-turn-disconnect'

import { NEVER_DELIVERED } from './lost-prompt'
import { noteLostTurn } from './undelivered-send'

import type { appendConversationMessages } from './db'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

let appended: Parameters<typeof appendConversationMessages>[0][] = []

useAgentDb({
  conversationStoppedSince: async () => false,
  appendConversationMessages: async (data) => {
    appended.push(data)
  },
})

const target = { userId: 'owner', teamId: 'team', targetSessionId: 'task' }

/** `lastOutcome` is how the turn ended, as the runtime that ran it recorded; a restarted one has none. */
function attach(state: string, reattached = true, lastOutcome?: unknown) {
  sessionsByConversation.set('team:task', {
    openabSessionId: 'sess-1',
    reattached: Promise.resolve(reattached),
    client: { getSessionExecutionState: async () => ({ state, lastOutcome }) },
  } as unknown as TeamSession)
}

const ended = { result: { stopReason: 'end_turn' } }

beforeEach(() => {
  appended = []
  sessionsByConversation.delete('team:task')
})

test('a turn its computer restarted under (an update) says it was cut off', async () => {
  // A restarted runtime comes back with its agent loaded (idle) or not yet (dormant).
  for (const state of ['dormant', 'interrupted', 'idle']) {
    appended = []
    attach(state)
    await noteLostTurn(target)
    expect(appended).toHaveLength(1)
    expect(appended[0]?.sessionId).toBe('task')
    expect(appended[0]?.messages[0]?.parts).toEqual([
      { type: 'text', text: expect.stringMatching(/^This message was cut off/) },
    ])
  }
})

test('a turn the runtime kept running or finished, or a session that did not come back, says nothing', async () => {
  attach('active')
  await noteLostTurn(target)
  // The runtime finished the turn while the connection was down, and recorded how.
  for (const state of ['idle', 'dormant']) {
    attach(state, true, ended)
    await noteLostTurn(target)
  }
  attach('dormant', false)
  await noteLostTurn(target)
  sessionsByConversation.delete('team:task')
  await noteLostTurn(target)
  expect(appended).toEqual([])
})

/** A restarted runtime, giving a prompt back or not; `puts` counts how often it waits again. */
async function lose(reclaim: () => Promise<boolean>, putBackCovers = true, localTurnKey?: string) {
  const asked: string[] = []
  let puts = 0

  sessionsByConversation.set('team:task', {
    openabSessionId: 'sess-1',
    reattached: Promise.resolve(true),
    client: {
      reclaimPrompt: async (_session: string, id: string) => {
        asked.push(id)

        return reclaim()
      },
      getSessionExecutionState: async () => ({ state: 'dormant' }),
    },
  } as unknown as TeamSession)
  await noteLostTurn({
    ...target,
    ...(localTurnKey ? { localTurnKey } : {}),
    lost: {
      id: 'prompt-1',
      sentAt: new Date(),
      putBack: async () => {
        puts += 1

        return putBackCovers
      },
    },
  })

  return { asked, puts, said: appended.map((entry) => entry.messages[0]?.parts) }
}

test('a send the agent never received waits again, with nothing said', async () => {
  expect(await lose(async () => true)).toEqual({ asked: ['prompt-1'], puts: 1, said: [] })
})

test('a send that never ran and cannot wait again says it was not sent', async () => {
  expect((await lose(async () => true, false)).said).toEqual([
    [{ type: 'text', text: `This message ${NEVER_DELIVERED}` }],
  ])
})

test('a prompt the runtime may have delivered is not sent again', async () => {
  // It reached the agent, or an older runtime does not know the request.
  for (const reclaim of [
    async () => false,
    async (): Promise<boolean> => {
      throw new Error('Method not found')
    },
  ]) {
    appended = []
    const { puts, said } = await lose(reclaim)

    expect(puts).toBe(0)
    expect(said).toEqual([
      [{ type: 'text', text: expect.stringMatching(/^This message was cut off/) }],
    ])
  }
})

test('a turn lost with its computer says the connection dropped, under the id the sweep uses', async () => {
  expect(await lose(async () => true, true, 'turn-1')).toMatchObject({ puts: 1, said: [] })
  expect((await lose(async () => false, true, 'turn-1')).said).toEqual([
    [{ type: 'text', text: LOCAL_TURN_DISCONNECT_NOTICE }],
  ])
  expect(appended[0]?.messages[0]?.id).toBe('local-turn-disconnect:turn-1')
})

test('a computer back with the turn still running, or its answer kept, says nothing', async () => {
  for (const [state, outcome] of [['active'], ['dormant', ended]] as const) {
    attach(state, true, outcome)
    await noteLostTurn({ ...target, localTurnKey: 'turn-1' })
  }
  expect(appended).toEqual([])
})

test('a connection that drops under the question is asked again once it is back', async () => {
  for (const [drops, puts] of [
    ['reclaim', 1],
    ['state', 0],
  ] as const) {
    appended = []
    let asked = 0
    const session = {
      openabSessionId: 'sess-1',
      reattached: Promise.resolve(true),
      client: {
        reclaimPrompt: async () => {
          if (drops === 'reclaim') drop()

          return drops === 'reclaim'
        },
        getSessionExecutionState: async () => {
          drop()

          return { state: 'idle' }
        },
      },
    } as unknown as TeamSession
    // The first question loses its connection, and the session comes back on another.
    const drop = () => {
      asked += 1
      if (asked > 1) return
      session.reattached = Promise.resolve(true)
      throw new Error('OpenAB ACP connection closed')
    }
    let put = 0

    sessionsByConversation.set('team:task', session)
    await noteLostTurn({
      ...target,
      lost: {
        id: 'prompt-1',
        sentAt: new Date(),
        putBack: async () => {
          put += 1

          return true
        },
      },
    })
    expect([asked, put, appended.length]).toEqual([2, puts, 1 - puts])
  }
})

/** A computer back after a crash; `proof`, whether its agent left word that it had begun no tool. */
async function crash(proof: boolean, askAgain?: () => Promise<boolean>) {
  const asked: unknown[][] = []

  sessionsByConversation.set('team:task', {
    openabSessionId: 'sess-1',
    reattached: Promise.resolve(true),
    client: {
      reclaimPrompt: async (...args: unknown[]) => {
        asked.push(args)

        return args[3] === true && proof
      },
      getSessionExecutionState: async () => ({ state: 'idle' }),
    },
  } as unknown as TeamSession)
  await noteLostTurn({
    ...target,
    localTurnKey: 'turn-1',
    lost: { id: 'prompt-1', sentAt: new Date(), putBack: async () => true, askAgain },
  })

  return { asked: asked.length, said: appended.length }
}

test('an answer cut before any tool is asked for again, and only what cannot be is told (MEP-3161)', async () => {
  let again = 0
  const ask = (queued: boolean) => async () => {
    again += 1

    return queued
  }

  expect(await crash(true, ask(true))).toEqual({ asked: 2, said: 0 })
  expect(again).toBe(1)
  // A tool had started, or the computer is older and keeps no proof.
  expect(await crash(false, ask(true))).toEqual({ asked: 2, said: 1 })
  expect(again).toBe(1)
  // One that never may be is not even asked about.
  appended = []
  expect(await crash(true)).toEqual({ asked: 1, said: 1 })
  // The queue did not take it.
  appended = []
  expect(await crash(true, ask(false))).toEqual({ asked: 2, said: 1 })
})
