import { expect, test } from 'bun:test'

import { TURN_PAUSE_LIMITS } from '@/config/mexerica-turn-pause'
import { createTurnWatchdog } from '@/mexerica/turn-guards/turn-watchdog'

import { TurnPaused, createTurnPauseGuard } from './guard'

import type { PausedToolUpdate } from './observer'
import type { NewTurnPause, TurnPause } from './store'

let n = 0
const step = (input: unknown = { path: '/a' }, status = 'completed'): PausedToolUpdate[] => {
  const toolCallId = `c-${++n}`

  return [
    {
      toolCallId,
      title: 'Read',
      rawInput: input,
      status: 'in_progress',
      acpCall: { tool: 'Read' },
    },
    { toolCallId, title: 'Read', status, acpCall: { tool: 'Read' } },
  ]
}

function setup(
  over: {
    waiting?: () => boolean | Promise<boolean>
    afterOpen?: () => void | Promise<void>
    afterFind?: () => void | Promise<void>
    waitingNow?: () => boolean
  } = {},
) {
  const frames: Record<string, unknown>[] = []
  const interrupted: Error[] = []
  const rows = new Map<string, TurnPause>()
  const opened: string[] = []
  const stopped = new AbortController()
  const guard = createTurnPauseGuard({
    limits: TURN_PAUSE_LIMITS,
    ttlMs: 60_000,
    scope: {
      teamId: 't1',
      sessionId: 's1',
      ownerUserId: 'u1',
      turnKey: 'turn-1',
      streamId: () => 'stream-1',
      channelId: 'chat-1',
    },
    signal: () => stopped.signal,
    emit: (frame) => frames.push(frame),
    interrupt: (reason) => interrupted.push(reason),
    waiting: over.waiting ?? (() => false),
    ...(over.waitingNow ? { waitingNow: over.waitingNow } : {}),
    store: {
      open: async (pause: NewTurnPause) => {
        if ([...rows.values()].some((row) => row.turnKey === pause.turnKey)) return null
        const row: TurnPause = { ...pause, _id: `p-${String(rows.size + 1)}`, status: 'paused' }

        rows.set(row._id, row)
        opened.push(row._id)
        await over.afterOpen?.()

        return row
      },
      find: async (id) => {
        const row = rows.get(id) ?? null

        await over.afterFind?.()

        return row
      },
      cancel: async (id) => {
        const row = rows.get(id)

        if (row) row.status = 'cancelled'
      },
      withdraw: async (id) => {
        rows.delete(id)
      },
    },
  })
  const run = (times: number) => {
    for (let i = 0; i < times; i++) for (const update of step()) guard.tool(update)
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

  return { guard, frames, interrupted, rows, opened, stopped, run, settled }
}

test('the twelfth identical call pauses: one record, one frame, the run is interrupted', async () => {
  const t = setup()

  t.run(11)
  await t.settled()
  expect(t.rows.size).toBe(0)
  t.run(1)
  await t.settled()
  expect([...t.rows.values()].map((row) => [row.status, row.code, row.count, row.tool])).toEqual([
    ['paused', 'repeat', 12, 'Read'],
  ])
  expect(t.frames).toEqual([
    {
      type: 'atlas-turn-guard',
      guard: 'paused',
      pauseId: 'p-1',
      code: 'repeat',
      count: 12,
      tool: 'Read',
      canReassign: true,
    },
  ])
  expect(t.interrupted).toHaveLength(1)
  expect(t.interrupted[0]).toBeInstanceOf(TurnPaused)
  t.run(5)
  await t.settled()
  expect(t.rows.size).toBe(1)
  expect(t.frames).toHaveLength(1)
})

test('a turn waiting on a person is never paused, and is once the wait is over', async () => {
  const watchdog = createTurnWatchdog()
  const t = setup({ waiting: () => watchdog.status().waitingOnHuman })
  const release = watchdog.humanWait()

  t.run(20)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  release()
  t.run(1)
  await t.settled()
  expect(t.rows.size).toBe(1)
  watchdog.dispose()
})

test('a pending permission holds the pause back until it is answered', async () => {
  const t = setup()
  const release = t.guard.hold()

  t.run(20)
  await t.settled()
  expect(t.rows.size).toBe(0)
  release()
  await t.settled()
  expect(t.rows.size).toBe(1)
  expect(t.interrupted).toHaveLength(1)
})

test('a decision that is still pending when the pause is due holds it back', async () => {
  let pending = true
  const t = setup({ waiting: () => pending })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  pending = false
  t.run(1)
  await t.settled()
  expect(t.rows.size).toBe(1)
})

test('a Stop that came first means no pause at all', async () => {
  const t = setup()

  t.stopped.abort()
  t.run(20)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})

test('a Stop that wins while the pause is being written cancels it and announces nothing', async () => {
  const t = setup({
    waiting: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      t.stopped.abort()

      return false
    },
  })

  t.run(12)
  await t.settled()
  await t.settled()
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  expect(t.rows.size).toBe(0)
})

test('a permission that opens while the pause is being written takes the pause back', async () => {
  let release: (() => void) | undefined
  const t = setup({
    afterOpen: () => {
      release ??= t.guard.hold()
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  const done = release as unknown as () => void

  done()
  await t.settled()
  expect(t.rows.size).toBe(1)
  expect(t.frames).toHaveLength(1)
  expect(t.interrupted).toHaveLength(1)
})

test('a decision that appears while the pause is being written takes the pause back', async () => {
  let reads = 0
  const t = setup({ waiting: () => ++reads > 1 })

  t.run(12)
  await t.settled()
  expect(reads).toBeGreaterThanOrEqual(2)
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})

test('a tool that starts while the pause is being written takes the pause back until it ends', async () => {
  const [begin, end] = step({ path: '/other' })
  let started = false
  const t = setup({
    afterOpen: () => {
      if (started) return
      started = true
      t.guard.tool(begin!)
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  t.guard.tool(end!)
  await t.settled()
  expect(t.rows.size).toBe(1)
  expect(t.frames).toHaveLength(1)
})

test('a tool that starts during the last lookup takes the pause back before anything is announced', async () => {
  const [begin, end] = step({ path: '/late' })
  let started = false
  const t = setup({
    afterFind: () => {
      if (started) return
      started = true
      t.guard.tool(begin!)
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  t.guard.tool(end!)
  await t.settled()
  expect(t.rows.size).toBe(1)
  expect(t.frames).toHaveLength(1)
  expect(t.interrupted).toHaveLength(1)
})

test('a tool that started and ended during an await still overtakes the attempt, which is made again', async () => {
  const [begin, end] = step({ path: '/blink' })
  let blinked = false
  const t = setup({
    afterFind: () => {
      if (blinked) return
      blinked = true
      t.guard.tool(begin!)
      t.guard.tool(end!)
    },
  })

  t.run(12)
  await t.settled()
  await t.settled()
  expect(t.opened).toHaveLength(2)
  expect(t.rows.size).toBe(1)
  expect(t.frames).toHaveLength(1)
  expect(t.interrupted).toHaveLength(1)
})

test('a permission that opens during the last lookup holds the announcement back', async () => {
  let release: (() => void) | undefined
  const t = setup({
    afterFind: () => {
      release ??= t.guard.hold()
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
  const done = release as unknown as () => void

  done()
  await t.settled()
  expect(t.frames).toHaveLength(1)
  expect(t.interrupted).toHaveLength(1)
})

test('a wait on a person that appears during the last lookup is seen without another read', async () => {
  let waits = false
  const t = setup({
    waitingNow: () => waits,
    afterFind: () => {
      waits = true
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})

test('a Stop that lands during the last lookup announces nothing and interrupts nothing', async () => {
  const t = setup({
    afterFind: () => {
      t.stopped.abort()
    },
  })

  t.run(12)
  await t.settled()
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})

test('a turn that ends during the last lookup leaves no pause, no frame and no interruption', async () => {
  const t = setup({
    afterFind: () => {
      t.guard.dispose()
    },
  })

  t.run(12)
  await t.settled()
  await t.settled()
  expect(t.opened).toHaveLength(1)
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})

test('a turn that ends while the pause is being written takes the record back', async () => {
  const t = setup({
    afterOpen: () => {
      t.guard.dispose()
    },
  })

  t.run(12)
  await t.settled()
  expect(t.rows.size).toBe(0)
  expect(t.frames).toEqual([])
  expect(t.interrupted).toEqual([])
})
