import assert from 'node:assert/strict'

import { afterAll, beforeEach, mock, test } from 'bun:test'
import * as React from 'react'

import type { Tab } from '../../components/agent/panel/model'
import type { TextStreamBuffer } from '../../components/agent/panel/streamBuffer'

// The hook only memoizes callbacks and reads the signed-in user, so it runs here without a renderer.
let signedIn: { id: string } | null = null

mock.module('react', () => ({
  ...React,
  useCallback: <T,>(fn: T) => fn,
  useRef: <T,>(value: T) => ({ current: value }),
  useContext: () => signedIn,
}))
mock.module('../../lib/frontendErrorReporter', () => ({
  reportFrontendError: () => {},
  setFrontendErrorReporter: () => {},
}))

const { useTextStreaming: createTextStreaming } =
  await import('../../components/agent/panel/useTextStreaming')
const { handleSseControlFrame } = await import('../../components/agent/panel/agentEventsSse')

const TICK = 16

class Clock {
  now = 0
  private seq = 0
  readonly timers = new Map<number, { at: number; fn: () => void }>()

  setTimeout = (fn: () => void, ms = 0) => {
    this.seq += 1
    this.timers.set(this.seq, { at: this.now + ms, fn })

    return this.seq
  }

  clearTimeout = (id: number | null | undefined) => {
    if (id != null) this.timers.delete(id)
  }

  advance(ms: number) {
    const target = this.now + ms

    for (;;) {
      let next: [number, { at: number; fn: () => void }] | undefined

      for (const entry of this.timers) {
        if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) next = entry
      }
      if (!next) break
      this.timers.delete(next[0])
      this.now = next[1].at
      next[1].fn()
    }
    this.now = target
  }
}

let clock: Clock
let visibility: 'visible' | 'hidden'
let reducedMotion: boolean

const realNow = performance.now

afterAll(() => {
  performance.now = realNow
})

beforeEach(() => {
  clock = new Clock()
  visibility = 'visible'
  reducedMotion = false
  performance.now = () => clock.now
  Object.assign(globalThis, {
    window: {
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      matchMedia: (query: string) => ({
        matches: reducedMotion && query.includes('reduce'),
      }),
    },
    document: {
      get visibilityState() {
        return visibility
      },
    },
  })
})

type Update = { at: number; streamId: string; text: string }

function harness(streamIds = ['s1']) {
  const tabsRef = {
    current: streamIds.map(
      (id) => ({ streamId: id, sessionId: id, messages: [] }) as unknown as Tab,
    ),
  }
  const textBuffersRef = { current: new Map<string, TextStreamBuffer>() }
  const updates: Update[] = []
  const asked = { count: 0 }
  const textOf = (tab: Tab) =>
    tab.messages
      .flatMap((m) => m.parts)
      .map((p) => (p.type === 'text' ? p.text : `<${p.type}>`))
      .join('')
  const setTabs = (updater: Tab[] | ((prev: Tab[]) => Tab[])) => {
    asked.count += 1
    const prev = tabsRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater

    if (next === prev) return
    tabsRef.current = next
    next.forEach((tab, i) => {
      if (tab !== prev[i] && tab.streamId) {
        updates.push({ at: clock.now, streamId: tab.streamId, text: textOf(tab) })
      }
    })
  }
  const streaming = createTextStreaming({
    queueTranscriptSync: () => {},
    setTabs: setTabs as never,
    tabsRef: tabsRef as never,
    teamIdRef: { current: 'team' } as never,
    textBuffersRef: textBuffersRef as never,
  })
  const frame = (sse: Record<string, unknown>, streamId = 's1') =>
    handleSseControlFrame(
      {
        ...streaming,
        queueTranscriptSync: () => {},
        setTabs: setTabs as never,
        tabsRef: tabsRef as never,
        turnCompleteRef: { current: new Set() } as never,
        turnPausedRef: { current: new Map() } as never,
      },
      streamId,
      sse,
    )
  const ends = new Map<string, number[]>()
  const end = (streamId: string) => {
    const run = () => {
      if (streaming.deferEndUntilTextDrained(streamId, run)) return
      const entry = textBuffersRef.current.get(streamId)

      if (entry?.timer != null) window.clearTimeout(entry.timer)
      textBuffersRef.current.delete(streamId)
      if (entry?.text) streaming.appendTextToStream(streamId, entry.text)
      ends.set(streamId, [...(ends.get(streamId) ?? []), clock.now])
    }

    run()
  }
  const shown = (streamId = 's1') => {
    const tab = tabsRef.current.find((t) => t.streamId === streamId)

    return tab ? textOf(tab) : ''
  }

  return { streaming, tabsRef, textBuffersRef, updates, asked, frame, ends, end, shown }
}

const WORDS = 'O agente leu o arquivo, achou o erro e corrigiu. '

function sample(size: number): string {
  return WORDS.repeat(Math.ceil(size / WORDS.length) + 1).slice(0, size)
}

function fragments(text: string, seed: number): string[] {
  const chars = Array.from(text)
  const out: string[] = []
  let i = 0
  let n = seed

  while (i < chars.length) {
    n = (n * 31 + 7) % 97
    const size = 1 + (n % 7)

    out.push(chars.slice(i, i + size).join(''))
    i += size
  }

  return out
}

function maxUpdatesPerTick(updates: Update[], streamId: string): number {
  const perTime = new Map<number, number>()

  for (const u of updates) {
    if (u.streamId === streamId) perTime.set(u.at, (perTime.get(u.at) ?? 0) + 1)
  }

  return Math.max(0, ...perTime.values())
}

test('a 1,000 character block reaches the screen in one update, within one tick', () => {
  const h = harness()
  const text = sample(1_000)

  h.streaming.enqueueTextDelta('s1', text)
  clock.advance(TICK)

  assert.equal(h.shown(), text)
  assert.equal(h.updates.length, 1)
  assert.ok(h.updates[0].at <= TICK)
})

test('a steady answer redraws at most 20 times a second, and a lone delta still shows in one tick', () => {
  const h = harness()

  // 80 one-token events a second, for one second.
  for (let i = 0; i < 80; i += 1) {
    h.frame({ type: 'text-delta', delta: 'abcd' })
    clock.advance(12.5)
  }
  const drawn = h.updates.filter((u) => u.text)

  assert.ok(drawn.length <= 21, String(drawn.length))
  assert.equal(h.asked.count, drawn.length)

  clock.advance(500)
  assert.equal(h.shown(), 'abcd'.repeat(80))
  h.frame({ type: 'text-delta', delta: '!' })
  clock.advance(TICK)
  assert.equal(h.shown(), `${'abcd'.repeat(80)}!`)
})

test('the end does not wait for the rest of the step', () => {
  const h = harness()

  h.streaming.enqueueTextDelta('s1', 'Pronto')
  clock.advance(TICK)
  h.streaming.enqueueTextDelta('s1', '.')
  h.end('s1')
  clock.advance(60_000)

  assert.deepEqual(h.ends.get('s1'), [TICK])
  assert.equal(h.shown(), 'Pronto.')
})

test('a phase change shows the waiting text first, and text after it ends the phase', () => {
  const h = harness()
  const phase = () => h.tabsRef.current[0].phase

  h.frame({ type: 'text-delta', delta: 'Um. ' })
  h.frame({ type: 'phase', phase: 'thinking' })
  assert.equal(h.shown(), 'Um. ')
  assert.equal(phase(), 'thinking')

  h.frame({ type: 'text-delta', delta: 'Dois.' })
  clock.advance(60_000)
  assert.equal(phase(), null)
  h.frame({ type: 'atlas-turn-complete' })
  assert.equal(h.shown(), 'Um. Dois.')
})

test('the end of the turn does not wait for buffered text', () => {
  const h = harness()
  const text = sample(1_000)

  h.streaming.enqueueTextDelta('s1', text)
  h.end('s1')
  clock.advance(60_000)

  assert.deepEqual(h.ends.get('s1'), [0])
  assert.equal(h.shown(), text)
  assert.equal(clock.timers.size, 0)
})

for (const size of [0, 1, 1_000, 1_999, 2_000, 2_001]) {
  for (const mode of ['block', 'fragments'] as const) {
    test(`${String(size)} characters as ${mode}: exact text, one end, no orphan timer`, () => {
      const h = harness()
      const text = sample(size)
      const deltas = mode === 'block' ? [text] : fragments(text, size)
      const firstAt = clock.now

      for (const delta of deltas) {
        h.streaming.enqueueTextDelta('s1', delta)
        clock.advance(5)
      }
      const lastAt = clock.now - 5

      h.end('s1')
      clock.advance(60_000)

      assert.equal(h.shown(), text)
      assert.equal(h.ends.get('s1')?.length, 1)
      assert.ok((h.ends.get('s1')?.[0] ?? Infinity) - lastAt <= TICK)
      if (h.updates.length > 0) assert.ok(h.updates[0].at - firstAt <= TICK)
      assert.ok(maxUpdatesPerTick(h.updates, 's1') <= 1)
      assert.equal(clock.timers.size, 0)
      assert.equal(h.textBuffersRef.current.size, 0)
    })
  }
}

test('surrogate pairs, ZWJ sequences and accents split across deltas arrive intact', () => {
  const h = harness()
  const text = 'Família 👩‍👩‍👧 feliz, coração ❤️ e 🇧🇷.'
  const units = text.split('')

  for (const unit of units) {
    h.streaming.enqueueTextDelta('s1', unit)
    clock.advance(3)
    assert.equal(/[\uD800-\uDBFF]$/.test(h.shown()), false)
  }
  h.end('s1')
  clock.advance(60_000)

  assert.equal(h.shown(), text)
})

test('code blocks keep their exact text', () => {
  const h = harness()
  const text = 'Veja:\n\n```ts\nconst a = [1, 2]\nconsole.log(a)\n```\nPronto.'

  for (const delta of fragments(text, 3)) {
    h.streaming.enqueueTextDelta('s1', delta)
    clock.advance(4)
  }
  h.end('s1')
  clock.advance(60_000)

  assert.equal(h.shown(), text)
})

test('a Markdown link or image split in label or URL never paints half open', () => {
  for (const text of [
    'Leia [o guia](https://example.com/guia) antes.',
    'Gráfico: ![vendas](https://example.com/v.png) fim.',
    'Ref [o guia][1] e pronto.',
  ]) {
    const h = harness()

    for (const delta of fragments(text, text.length)) {
      h.streaming.enqueueTextDelta('s1', delta)
      clock.advance(TICK)
      assert.equal(/\]\([^)]*$/.test(h.shown()), false, h.shown())
    }
    h.end('s1')
    clock.advance(60_000)
    assert.equal(h.shown(), text)
  }
})

test('a link that never closes is shown whole at the end, without loss', () => {
  const h = harness()
  const text = 'Abra [o painel](https://example.com/sem-fim'

  h.streaming.enqueueTextDelta('s1', text)
  clock.advance(TICK * 3)
  assert.equal(h.shown(), 'Abra ')
  h.end('s1')
  clock.advance(60_000)

  assert.equal(h.shown(), text)
  assert.deepEqual(h.ends.get('s1')?.length, 1)
  assert.equal(clock.timers.size, 0)
})

test('a tool part between text keeps the order of arrival', () => {
  const h = harness()

  h.streaming.enqueueTextDelta('s1', 'Vou ler. ')
  clock.advance(TICK)
  h.tabsRef.current = h.tabsRef.current.map((tab) => ({
    ...tab,
    messages: tab.messages.map((m) => ({
      ...m,
      parts: [...m.parts, { type: 'tool', toolCallId: 't1', toolName: 'read' } as never],
    })),
  }))
  h.streaming.enqueueTextDelta('s1', 'Li.')
  h.end('s1')
  clock.advance(60_000)

  assert.equal(h.shown(), 'Vou ler. <tool>Li.')
})

test('two streams at once never mix', () => {
  const h = harness(['s1', 's2'])
  const a = sample(700)
  const b = 'Outro bot responde em paralelo. '.repeat(20)
  const fa = fragments(a, 5)
  const fb = fragments(b, 9)

  for (let i = 0; i < Math.max(fa.length, fb.length); i += 1) {
    if (fa[i]) h.streaming.enqueueTextDelta('s1', fa[i])
    if (fb[i]) h.streaming.enqueueTextDelta('s2', fb[i])
    clock.advance(4)
  }
  h.end('s1')
  h.end('s2')
  clock.advance(60_000)

  assert.equal(h.shown('s1'), a)
  assert.equal(h.shown('s2'), b)
  assert.equal(h.ends.get('s1')?.length, 1)
  assert.equal(h.ends.get('s2')?.length, 1)
  assert.ok(maxUpdatesPerTick(h.updates, 's1') <= 1)
  assert.ok(maxUpdatesPerTick(h.updates, 's2') <= 1)
})

test('an end before the first tick still shows everything, once', () => {
  const h = harness()

  h.streaming.enqueueTextDelta('s1', 'Rápido.')
  h.end('s1')
  clock.advance(60_000)

  assert.equal(h.shown(), 'Rápido.')
  assert.deepEqual(h.ends.get('s1'), [0])
})

test('stop or pause flushes pending text at once and clears the tick', () => {
  const h = harness()

  h.streaming.enqueueTextDelta('s1', 'Parando agora')
  h.streaming.flushTextBuffer('s1')

  assert.equal(h.shown(), 'Parando agora')
  assert.equal(clock.timers.size, 0)
  h.streaming.enqueueTextDelta('s1', ', retomando.')
  h.end('s1')
  clock.advance(60_000)
  assert.equal(h.shown(), 'Parando agora, retomando.')
})

test('a stream that goes away with a pending tick leaves no timer and drains once', () => {
  const h = harness()
  let drained = 0

  h.streaming.enqueueTextDelta('s1', 'Texto [link](https://exa')
  h.streaming.deferEndUntilTextDrained('s1', () => {
    drained += 1
  })
  h.tabsRef.current = []
  clock.advance(1_000)

  assert.equal(drained, 1)
  assert.equal(clock.timers.size, 0)
  assert.equal(h.textBuffersRef.current.size, 0)
})

test('a hidden window shows text and ends the turn without any timer', () => {
  const h = harness()

  visibility = 'hidden'
  for (const delta of fragments(sample(500), 2)) h.streaming.enqueueTextDelta('s1', delta)
  assert.equal(clock.timers.size, 0)
  h.end('s1')

  assert.deepEqual(h.ends.get('s1'), [0])
  assert.equal(h.shown(), sample(500))
  assert.equal(clock.timers.size, 0)
})

test('hiding the window with text pending ends the turn immediately', () => {
  const h = harness()

  h.streaming.enqueueTextDelta('s1', sample(300))
  visibility = 'hidden'
  h.end('s1')

  assert.deepEqual(h.ends.get('s1'), [0])
  assert.equal(h.shown(), sample(300))
  assert.equal(clock.timers.size, 0)
})

test('reduced motion takes the same time as full motion', () => {
  const run = () => {
    clock = new Clock()
    Object.assign(globalThis.window, {
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
    })
    const h = harness()

    for (const delta of fragments(sample(1_000), 4)) {
      h.streaming.enqueueTextDelta('s1', delta)
      clock.advance(2)
    }
    h.end('s1')
    clock.advance(60_000)

    return { updates: h.updates.map((u) => u.at), end: h.ends.get('s1') }
  }

  reducedMotion = false
  const full = run()

  reducedMotion = true
  const reduced = run()

  assert.deepEqual(reduced, full)
})

test('the stop notification names the account of the window that asks for it', () => {
  const asked: Record<string, unknown>[] = []

  Object.assign(globalThis.window, {
    api: {
      apiUrlSync: () => 'https://api.example.test/',
      agentNotifyStopped: (args: Record<string, unknown>) => {
        asked.push(args)

        return Promise.resolve()
      },
    },
  })
  for (const user of [{ id: 'u1' }, null]) {
    signedIn = user
    harness().streaming.fireStopNotification({ title: 'Done', body: 'ok' }, 'sess-1')
  }
  signedIn = null
  assert.deepEqual(
    asked.map((args) => args.owner),
    ['u1@https://api.example.test', undefined],
  )
  assert.equal(asked[0].teamId, 'team')
})
