// The real ACP client with its default windows, on a simulated clock: hours go
// by with no frame at all from a runtime whose connection is still open.
import { afterEach, describe, expect, test } from 'bun:test'

import { connect, update } from './scripted-runtime'

import type { ScriptedSocket } from './scripted-runtime'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/openab-acp-client'

const HOURS = 3 * 60 * 60_000
// The client's default wait for any frame.
const INACTIVITY = 180_000

// A hand-rolled clock: the module-registry guard keeps `jest` out of the suite.
type Pending = { at: number; fn: () => void }
const real = { setTimeout, clearTimeout, now: Date.now }
let clock: { now: number; next: number; timers: Map<number, Pending> } | undefined

function useSimulatedClock() {
  const state = { now: real.now(), next: 1, timers: new Map<number, Pending>() }

  clock = state
  globalThis.setTimeout = ((fn: () => void, ms = 0) => {
    const id = state.next++

    state.timers.set(id, { at: state.now + ms, fn })

    return id
  }) as unknown as typeof setTimeout
  globalThis.clearTimeout = ((id: unknown) => {
    state.timers.delete(id as number)
  }) as typeof clearTimeout
  Date.now = () => state.now
}

function useRealClock() {
  globalThis.setTimeout = real.setTimeout
  globalThis.clearTimeout = real.clearTimeout
  Date.now = real.now
  clock = undefined
}

function tick(ms: number) {
  const state = clock!
  const until = state.now + ms

  for (;;) {
    const due = [...state.timers.entries()]
      .filter(([, timer]) => timer.at <= until)
      .sort(([, a], [, b]) => a.at - b.at)[0]

    if (!due) break
    state.timers.delete(due[0])
    state.now = due[1].at
    due[1].fn()
  }
  state.now = until
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

async function advance(ms: number) {
  // In steps, so every re-armed deadline gets its turn.
  for (let left = ms; left > 0; left -= 30_000) {
    tick(Math.min(30_000, left))
    await flush()
  }
}

const cancels = (socket: ScriptedSocket) =>
  socket.sent.filter((frame) => frame.includes('session/cancel')).length

async function start(sessionId: string, permission?: () => Promise<unknown>) {
  // Faked before the prompt, so its very first deadline runs on the simulated clock.
  useSimulatedClock()
  const { client, socket } = await connect({})
  const updates: PreviewAgentUpdate[] = []
  const state = { settled: false, error: undefined as unknown }
  const prompting = client
    .prompt(
      sessionId,
      'hi',
      () => {},
      (u) => updates.push(u),
      permission as Parameters<typeof client.prompt>[4],
    )
    .catch((error: unknown) => {
      state.error = error
    })
    .finally(() => {
      state.settled = true
    })

  await flush()
  const id = (JSON.parse(socket.sent[0]!) as { id: number }).id

  return { client, socket, updates, state, prompting, id }
}

const quiet = (updates: PreviewAgentUpdate[]) => updates.filter((u) => u.kind === 'turn-quiet')

afterEach(useRealClock)

describe('turn watchdog on a simulated clock', () => {
  test('a decision pending for hours with no frame keeps the session, then resumes normally', async () => {
    let decide: (() => void) | undefined
    const run = await start(
      's-ask',
      () =>
        new Promise((resolve) => {
          decide = () => {
            resolve({ outcome: { outcome: 'selected', optionId: 'allow' } })
          }
        }),
    )

    run.socket.receive({
      jsonrpc: '2.0',
      id: 900,
      method: 'session/request_permission',
      params: {
        sessionId: 's-ask',
        toolCall: { toolCallId: 'perm', title: 'Run' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      },
    })
    await advance(HOURS)
    expect(run.state.settled).toBe(false)
    expect(cancels(run.socket)).toBe(0)
    expect(run.socket.readyState).toBe(1)
    expect(quiet(run.updates)).toEqual([])

    decide?.()
    await flush()
    expect(run.socket.sent.some((frame) => frame.includes('"id":900'))).toBe(true)
    run.socket.receive({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's-ask',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
      },
    })
    run.socket.receive({ jsonrpc: '2.0', id: run.id, result: { stopReason: 'end_turn' } })
    await flush()
    expect(run.state).toEqual({ settled: true, error: undefined })
  })

  test('a person who answers just before a deadline does not lose the turn to it', async () => {
    let decide: (() => void) | undefined
    const run = await start(
      's-late',
      () =>
        new Promise((resolve) => {
          decide = () => {
            resolve({ outcome: { outcome: 'selected', optionId: 'allow' } })
          }
        }),
    )

    run.socket.receive({
      jsonrpc: '2.0',
      id: 900,
      method: 'session/request_permission',
      params: {
        sessionId: 's-late',
        toolCall: { toolCallId: 'perm', title: 'Run' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      },
    })
    await advance(INACTIVITY - 1000)
    decide?.()
    await flush()
    await advance(2000)
    expect(run.state.settled).toBe(false)
    expect(cancels(run.socket)).toBe(0)
    await advance(2 * INACTIVITY)
    expect(run.state.settled).toBe(true)
    expect(String(run.state.error)).toContain('timed out')
  })

  test('a tool silent for hours is never aborted, shows quiet, and Stop releases the session', async () => {
    const run = await start('s-build')

    run.socket.receive(
      update('s-build', { sessionUpdate: 'tool_call', toolCallId: 'build', status: 'in_progress' }),
    )
    await advance(HOURS)
    expect(run.state.settled).toBe(false)
    expect(cancels(run.socket)).toBe(0)
    expect(run.socket.readyState).toBe(1)
    expect(quiet(run.updates)).toEqual([
      { kind: 'turn-quiet', quiet: true, since: expect.any(Number) },
    ])

    run.client.cancel('s-build')
    expect(cancels(run.socket)).toBe(1)
    run.socket.receive({ jsonrpc: '2.0', id: run.id, result: { stopReason: 'cancelled' } })
    await flush()
    expect(run.state).toEqual({ settled: true, error: undefined })
    await advance(HOURS)
    expect(quiet(run.updates)).toHaveLength(1)
    expect(cancels(run.socket)).toBe(1)
  })

  test('a real drop during a silent tool ends the turn as lost and leaves no watchdog behind', async () => {
    const run = await start('s-drop')

    run.socket.receive(
      update('s-drop', { sessionUpdate: 'tool_call', toolCallId: 't', status: 'in_progress' }),
    )
    await advance(60_000)
    run.socket.close()
    await flush()
    expect(run.state.settled).toBe(true)
    expect(String(run.state.error)).not.toContain('timed out')
    await advance(HOURS)
    expect(quiet(run.updates)).toEqual([])
    expect(cancels(run.socket)).toBe(0)
  })

  test('an agent that dies mid-tool ends the turn with its error and nothing keeps running', async () => {
    const run = await start('s-died')

    run.socket.receive(
      update('s-died', { sessionUpdate: 'tool_call', toolCallId: 't', status: 'in_progress' }),
    )
    run.socket.receive({
      jsonrpc: '2.0',
      id: run.id,
      error: { code: -32603, message: 'agent process exited' },
    })
    await flush()
    expect(run.state.settled).toBe(true)
    expect(run.state.error).toBeDefined()
    await advance(HOURS)
    expect(quiet(run.updates)).toEqual([])
    expect(cancels(run.socket)).toBe(0)
  })

  test('with no tool and no person, silence ends the turn once, at the first deadline', async () => {
    const run = await start('s-stuck')

    await advance(HOURS)
    expect(run.state.settled).toBe(true)
    expect(String(run.state.error)).toContain('timed out')
    expect(cancels(run.socket)).toBe(1)
  })
})
