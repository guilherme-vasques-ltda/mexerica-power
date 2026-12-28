import { describe, expect, test } from 'bun:test'

import { createTurnWatchdog } from './turn-watchdog'

import type { TurnQuietState } from './turn-watchdog'

function fakeClock() {
  let now = 1_000_000
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()

  return {
    now: () => now,
    timers: {
      set: (fn: () => void, ms: number) => {
        const id = nextId++

        timers.set(id, { at: now + ms, fn })

        return id
      },
      clear: (id: unknown) => {
        timers.delete(id as number)
      },
    },
    advance(ms: number) {
      const until = now + ms

      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= until)
          .sort(([, a], [, b]) => a.at - b.at)[0]

        if (!due) break
        timers.delete(due[0])
        now = due[1].at
        due[1].fn()
      }
      now = until
    },
    pending: () => timers.size,
  }
}

const frame = (sessionUpdate: string, extra: Record<string, unknown> = {}) => ({
  sessionId: 's',
  update: { sessionUpdate, ...extra },
})
const toolStart = (id: string) => frame('tool_call', { toolCallId: id, status: 'pending' })
const toolRunning = (id: string) =>
  frame('tool_call_update', { toolCallId: id, status: 'in_progress' })
const toolDone = (id: string, status = 'completed') =>
  frame('tool_call_update', { toolCallId: id, status })
const text = () => frame('agent_message_chunk', { content: { type: 'text', text: 'hi' } })

function setup() {
  const clock = fakeClock()
  const quiet: TurnQuietState[] = []
  let stalls = 0
  const watchdog = createTurnWatchdog({
    quietAfterMs: 60_000,
    now: clock.now,
    timers: clock.timers,
    onQuiet: (state) => quiet.push(state),
    onStall: () => {
      stalls++
    },
  })

  return { clock, quiet, watchdog, stalls: () => stalls }
}

describe('createTurnWatchdog', () => {
  test('a turn waiting on a person is never stalled, however long it waits', () => {
    const { clock, watchdog, quiet, stalls } = setup()
    const release = watchdog.humanWait()

    for (let i = 0; i < 10; i++) {
      clock.advance(40 * 60_000)
      expect(watchdog.checkStall()).toBe('exempt')
    }
    expect(stalls()).toBe(0)
    expect(quiet).toEqual([])
    release()
    release()
    expect(watchdog.status().waitingOnHuman).toBe(false)
  })

  test('an answer given as the window ends buys a whole new window, and only one', () => {
    const { watchdog, stalls } = setup()

    watchdog.humanWait()()
    expect(watchdog.checkStall()).toBe('exempt')
    expect(stalls()).toBe(0)
    expect(watchdog.checkStall()).toBe('stall')
    expect(stalls()).toBe(1)
  })

  test('progress after the answer leaves the next silent window a stall', () => {
    const { watchdog } = setup()

    watchdog.humanWait()()
    watchdog.observe({ update: { sessionUpdate: 'agent_message_chunk' } }, true)
    expect(watchdog.checkStall()).toBe('stall')
  })

  test('a tool waiting on a person is exempt and never reported as quiet', () => {
    const { clock, watchdog, quiet } = setup()

    watchdog.observe(toolStart('t1'), true)
    const release = watchdog.humanWait()

    clock.advance(10 * 60_000)
    expect(watchdog.checkStall()).toBe('exempt')
    expect(quiet).toEqual([])
    release()
    expect(watchdog.status().quiet).toBe(false)
  })

  test('a long tool with no output turns quiet instead of being stopped, and recovers on the next event', () => {
    const { clock, watchdog, quiet, stalls } = setup()

    watchdog.observe(toolStart('build'), true)
    watchdog.observe(toolRunning('build'), true)
    const since = clock.now()

    clock.advance(59_999)
    expect(quiet).toEqual([])
    clock.advance(1)
    expect(quiet).toEqual([{ quiet: true, since }])
    expect(watchdog.status()).toMatchObject({ quiet: true, toolsInFlight: 1 })

    clock.advance(40 * 60_000)
    expect(watchdog.checkStall()).toBe('quiet')
    expect(stalls()).toBe(0)
    expect(quiet).toHaveLength(1)

    watchdog.observe(text(), true)
    expect(quiet.at(-1)).toEqual({ quiet: false, since: clock.now() })
    expect(watchdog.status().quiet).toBe(false)
  })

  test('liveness frames do not end the quiet state', () => {
    const { clock, watchdog, quiet } = setup()

    watchdog.observe(toolStart('t'), true)
    clock.advance(60_000)
    watchdog.observe(frame('usage_update'), false)
    expect(watchdog.status().quiet).toBe(true)
    expect(quiet).toHaveLength(1)
  })

  test('the stall window turns a tool turn quiet even before the quiet timer', () => {
    const { clock, watchdog, quiet } = setup()

    watchdog.observe(toolStart('t'), true)
    clock.advance(1_000)
    expect(watchdog.checkStall()).toBe('quiet')
    expect(quiet).toHaveLength(1)
  })

  test('with no tool in flight a silent turn stalls once', () => {
    const { clock, watchdog, stalls } = setup()

    watchdog.observe(toolStart('t'), true)
    watchdog.observe(toolDone('t'), true)
    clock.advance(40 * 60_000)
    expect(watchdog.status().toolsInFlight).toBe(0)
    expect(watchdog.checkStall()).toBe('stall')
    expect(watchdog.checkStall()).toBe('stall')
    expect(stalls()).toBe(1)
  })

  test('failed and partial tool updates keep the in-flight set right', () => {
    const { watchdog } = setup()

    watchdog.observe(toolStart('a'), true)
    watchdog.observe(toolStart('b'), true)
    watchdog.observe(frame('tool_call_update', { toolCallId: 'a' }), true)
    watchdog.observe(toolRunning('a'), true)
    expect(watchdog.status().toolsInFlight).toBe(2)
    watchdog.observe(toolDone('a', 'failed'), true)
    watchdog.observe(toolDone('b'), true)
    expect(watchdog.status().toolsInFlight).toBe(0)
  })

  test('a tool the adapter reports cancelled, stopped or exited is no longer in flight', () => {
    const { clock, watchdog, stalls } = setup()

    watchdog.observe(toolStart('a'), true)
    watchdog.observe(toolStart('b'), true)
    watchdog.observe(toolStart('c'), true)
    watchdog.observe(toolStart('live'), true)
    watchdog.observe(toolDone('a', 'cancelled'), true)
    watchdog.observe(toolDone('b', 'stopped'), true)
    watchdog.observe(
      frame('tool_call_update', { toolCallId: 'c', _meta: { terminal_exit: { exitCode: 1 } } }),
      true,
    )
    expect(watchdog.status().toolsInFlight).toBe(1)
    clock.advance(40 * 60_000)
    expect(watchdog.checkStall()).toBe('quiet')
    watchdog.observe(toolDone('live', 'cancelled'), true)
    clock.advance(40 * 60_000)
    expect(watchdog.checkStall()).toBe('stall')
    expect(stalls()).toBe(1)
  })

  test('dispose cancels the quiet timer and later checks change nothing', () => {
    const { clock, watchdog, quiet, stalls } = setup()

    watchdog.observe(toolStart('t'), true)
    watchdog.dispose()
    expect(clock.pending()).toBe(0)
    clock.advance(10 * 60_000)
    watchdog.observe(text(), true)
    expect(quiet).toEqual([])
    expect(stalls()).toBe(0)
  })
})
