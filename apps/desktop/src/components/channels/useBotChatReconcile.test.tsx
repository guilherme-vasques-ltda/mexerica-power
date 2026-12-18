import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeExecution } from '../../lib/runtimeExecution'

// The server's own reading of the Bot after its reply landed: idle, or a run
// still going that ends when the test releases it.
let probe: () => Promise<{
  runtimeState?: RuntimeExecution
  activeRun?: { streamId: string } | null
}>
let probes: unknown[][] = []
let waits: unknown[] = []
let stops: string[] = []
let ends: (() => void)[] = []
const releaseEnd = () => ends.shift()?.()

mock.module('../../api.ts', () => ({
  api: {
    agentGetConversation: async (...args: unknown[]) => {
      probes.push(args)

      return probe()
    },
  },
}))

const { getRuntimeStates, publishRuntimeStates, runtimeStateOf } =
  await import('../../lib/agentRuntimeStates')
const { runtimeTypingIn } = await import('../../lib/runtimeExecution')

const active = (): RuntimeExecution => ({ state: 'active', channelIds: ['chat'] })
const reply = [
  {
    id: 'm1',
    role: 'assistant',
    parts: [],
    metadata: {
      version: 1,
      source: 'agent.thread',
      sender: { type: 'agent', id: 'bot', displayName: 'Atlas', sentAt: '2026-12-18T00:00:00Z' },
    },
  },
] as unknown as Parameters<typeof import('./useBotWork').useBotChatReconcile>[3]

beforeEach(() => {
  publishRuntimeStates([['bot', { state: 'idle' }]])
  probe = async () => ({ runtimeState: { state: 'idle' }, activeRun: null })
  probes = []
  waits = []
  stops = []
  ends = []
})

// Act lets pending probes and effects run; stops once the server answer landed.
async function until(ready: () => boolean) {
  for (let tries = 0; tries < 100 && !ready(); tries++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
}

async function mounted(run: (dom: Window, unmount: () => Promise<void>) => Promise<void>) {
  const dom = new Window()
  const values = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  Object.assign(dom, {
    api: {
      agentWaitForRunEnd: (args: unknown) => {
        waits.push(args)

        return new Promise<void>((resolve) => {
          ends.push(resolve)
        })
      },
      agentStopWaitingForRunEnd: async (streamId: string) => {
        stops.push(streamId)
      },
    },
  })
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const { useBotChatReconcile } = await import('./useBotWork')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const Probe = () => {
    useBotChatReconcile('team', 'bot', 'chat', reply)

    return null
  }
  const unmount = async () => {
    await act(() => root.unmount())
  }

  try {
    await act(async () => {
      root.render(createElement(Probe))
    })
    await run(dom, unmount)
  } finally {
    await unmount().catch(() => {})
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

test('a Bot reply clears the stale active snapshot left by its old list row', async () => {
  publishRuntimeStates([['bot', active()]])
  assert.equal(runtimeTypingIn(runtimeStateOf('bot'), 'chat'), true, 'stale snapshot before')

  await mounted(async () => {
    await until(() => probes.length === 1 && runtimeStateOf('bot')?.state === 'idle')
  })

  assert.equal(runtimeTypingIn(runtimeStateOf('bot'), 'chat'), false)
  assert.equal(getRuntimeStates().get('bot')?.state, 'idle')
  assert.equal(probes.length, 1)
  assert.deepEqual(probes[0], ['bot', 'team', { tail: 1, messages: 'omit', runtimeState: 'omit' }])
})

test('a live turn the server still names is awaited and then read as idle', async () => {
  publishRuntimeStates([['bot', active()]])
  let probeCount = 0

  probe = async () => {
    probeCount++

    return probeCount === 1
      ? { runtimeState: active(), activeRun: { streamId: 's1' } }
      : { runtimeState: { state: 'idle' }, activeRun: null }
  }

  await mounted(async () => {
    await until(() => waits.length === 1)
    assert.equal(waits.length, 1)
    assert.deepEqual(waits[0], { sessionId: 'bot', teamId: 'team', streamId: 's1' })
    assert.equal(runtimeTypingIn(runtimeStateOf('bot'), 'chat'), true, 'stays while live')

    await act(async () => {
      releaseEnd()
    })
    await until(() => probeCount === 2 && runtimeStateOf('bot')?.state === 'idle')
    assert.equal(probeCount, 2)
    assert.equal(runtimeTypingIn(runtimeStateOf('bot'), 'chat'), false)
  })
})

test('unmounting stops waiting for the turn the server named', async () => {
  publishRuntimeStates([['bot', active()]])
  probe = async () => ({ runtimeState: active(), activeRun: { streamId: 's2' } })

  await mounted(async (_dom, unmount) => {
    await until(() => waits.length === 1)
    assert.equal(waits.length, 1)
    await unmount()
    assert.deepEqual(stops, ['s2'])
  })
})

test('a wait that ends while the server still names the turn waits again for it', async () => {
  publishRuntimeStates([['bot', active()]])
  let probeCount = 0

  probe = async () => {
    probeCount++

    return probeCount < 3
      ? { runtimeState: active(), activeRun: { streamId: 's3' } }
      : { runtimeState: { state: 'idle' }, activeRun: null }
  }

  await mounted(async () => {
    await until(() => waits.length === 1)
    assert.deepEqual(waits[0], { sessionId: 'bot', teamId: 'team', streamId: 's3' })

    await act(async () => {
      releaseEnd()
    })
    await until(() => waits.length === 2)
    assert.deepEqual(waits[1], { sessionId: 'bot', teamId: 'team', streamId: 's3' })
    assert.equal(
      runtimeTypingIn(runtimeStateOf('bot'), 'chat'),
      true,
      'still live while waiting again',
    )

    await act(async () => {
      releaseEnd()
    })
    await until(() => probeCount === 3 && runtimeStateOf('bot')?.state === 'idle')
    assert.equal(runtimeTypingIn(runtimeStateOf('bot'), 'chat'), false)
  })
})
