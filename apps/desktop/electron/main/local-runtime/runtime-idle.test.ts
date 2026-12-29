import assert from 'node:assert/strict'
import { test } from 'node:test'

import { agentsKnownIdle } from './runtime-turn.ts'

import type { SocketLike } from './tunnel-streams.ts'

type Deps = Parameters<typeof agentsKnownIdle>[0]

/** An agent's control socket: it lists `states`, or never answers. */
function agent(states: string[] | null): SocketLike {
  const target = new EventTarget()
  const answer = (id: number, result: object) =>
    queueMicrotask(() =>
      target.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id, result }) })),
    )

  queueMicrotask(() => target.dispatchEvent(new Event(states ? 'open' : 'close')))

  return Object.assign(target, {
    readyState: 1,
    close: () => undefined,
    send: (data: string) => {
      const { id } = JSON.parse(data) as { id: number }

      answer(id, id === 1 ? {} : { sessions: states?.map((state) => ({ state })) })
    },
  }) as unknown as SocketLike
}

const idle = (sockets: Record<string, SocketLike | null>) =>
  agentsKnownIdle({
    status: () => ({ agents: Object.fromEntries(Object.keys(sockets).map((key) => [key, {}])) }),
    connectRuntime: (_purpose: string, provider: string) => sockets[provider] ?? null,
  } as unknown as Deps)

test('agents at rest, or with no process here, are idle', async () => {
  assert.equal(await idle({}), true)
  assert.equal(await idle({ codex: null, 'claude-code': agent(['idle', 'dormant']) }), true)
})

test('one agent in a turn, in a state not known, or not answering is not idle', async () => {
  assert.equal(await idle({ codex: agent(['idle']), 'claude-code': agent(['active']) }), false)
  assert.equal(await idle({ codex: agent(['something new']) }), false)
  assert.equal(await idle({ codex: agent(null) }), false)
})
