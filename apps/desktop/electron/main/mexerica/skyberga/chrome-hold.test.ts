// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import { createChromeHold } from './chrome-hold.ts'

// The clock only moves when a test moves it, so a slow machine changes nothing here.
beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
})

/** For the answers of the server: over once the clock has moved this much. */
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Moves the clock, letting what each moment set off run before the next one. */
async function pass(ms: number, step = 1) {
  for (let moved = 0; moved <= ms; moved += step) {
    if (moved) mock.timers.tick(step)
    await new Promise((resolve) => setImmediate(resolve))
  }
}

type Body = { state: string; conversationId: string; pauseId: string }

function rig(answer: (state: string) => Promise<unknown>, renewMs?: number) {
  const sent: string[] = []
  const turns: number[] = []
  let grant: { conversationId: string; sessionId: string } | null = null
  let tell = () => {}
  const hold = createChromeHold(
    (async (method: string, route: string, body: Body) => {
      const [path, turn] = route.split('?turn=')

      assert.equal(`${method} ${path}`, 'PUT /mexerica-chrome/hold')
      turns.push(Number(turn))
      assert.deepEqual(Object.keys(body).sort(), ['conversationId', 'pauseId', 'state'])
      sent.push(`${body.state} ${body.conversationId} ${body.pauseId}`)

      return answer(body.state)
    }) as Parameters<typeof createChromeHold>[0],
    {
      grant: () => grant,
      subscribe: (listener: () => void) => {
        tell = listener

        return () => {}
      },
    } as unknown as Parameters<typeof createChromeHold>[1],
    renewMs,
  )
  const session = (id: string | null) => {
    grant = id ? { conversationId: `chat-${id}`, sessionId: id } : null
    tell()
  }

  session('a')

  return { hold, sent, turns, session }
}

test('a pause holds Chrome for the conversation of the session, and continuing lets it go', async () => {
  const { hold, sent } = rig(async () => ({ stopped: true }))

  await hold.stop()
  hold.go()
  await pass(5)
  assert.deepEqual(sent, ['paused chat-a a', 'running chat-a a'])
})

test('it says so when Chrome did not confirm the stop, and still lets go later', async () => {
  for (const answer of [
    async () => ({ stopped: false }),
    async () => {
      throw new Error('offline')
    },
  ]) {
    const { hold, sent } = rig(answer)

    await assert.rejects(hold.stop())
    hold.go()
    await pass(5)
    assert.deepEqual(sent, ['paused chat-a a', 'running chat-a a'])
  }
})

test('a long pause is renewed, and a slow renewal never lands after the release', async () => {
  const landed: string[] = []
  // As slow as the app lets a request be before it gives up.
  const { hold, sent } = rig(async (state) => {
    if (landed.length > 0 && state === 'paused') await wait(5000)
    landed.push(state)

    return { stopped: true }
  })

  await hold.stop()
  await pass(61_000, 500)
  assert.equal(sent.length, 4)
  assert.deepEqual(landed, ['paused', 'paused', 'paused'])
  hold.go()
  await pass(3500, 500)
  assert.deepEqual(landed, ['paused', 'paused', 'paused'])
  await pass(500, 500)
  assert.deepEqual(landed, ['paused', 'paused', 'paused', 'paused', 'running'])
  await pass(60_000, 500)
  assert.equal(landed.length, 5)
})

test('each renewal says whether Chrome is still stopped, and so does a hold that may have lapsed', async () => {
  let answer: () => Promise<unknown> = async () => ({ stopped: true })
  const { hold } = rig(() => answer())
  const said: boolean[] = []

  await hold.stop((stopped) => said.push(stopped))
  await pass(20_000, 500)
  assert.deepEqual(said, [true])
  answer = async () => ({ stopped: false })
  await pass(20_000, 500)
  assert.deepEqual(said, [true, false])
  answer = async () => ({ stopped: true })
  await pass(20_000, 500)
  assert.deepEqual(said, [true, false, true])
  answer = async () => {
    throw new Error('offline')
  }
  await pass(40_000, 500)
  assert.deepEqual(said, [true, false, true], 'the hold is still in force')
  await pass(20_000, 500)
  assert.deepEqual(said, [true, false, true, false])
  answer = async () => ({ stopped: true })
  await pass(20_000, 500)
  assert.deepEqual(said, [true, false, true, false, true])
})

test('only renewals lost in a row put the hold in doubt', async () => {
  let turn = 0
  const { hold } = rig(async () => {
    if (turn++ % 3) throw new Error('offline')

    return { stopped: true }
  })
  const said: boolean[] = []

  await hold.stop((stopped) => said.push(stopped))
  await pass(180_000, 500)
  assert.deepEqual(said, [true, true, true])
})

test('a renewal answered after Continue or the end says nothing', async () => {
  for (const over of ['go', 'end'] as const) {
    let slow = false
    const { hold } = rig(async () => {
      if (slow) await wait(3000)

      return { stopped: false }
    })
    const said: boolean[] = []

    await assert.rejects(hold.stop((stopped) => said.push(stopped)))
    slow = true
    await pass(21_000, 500)
    hold[over]()
    await pass(30_000, 500)
    assert.deepEqual(said, [], over)
  }
})

test('continuing is told again when the network fails, up to three times', async () => {
  for (const failures of [2, 9]) {
    let failed = 0
    const { hold, sent, turns } = rig(async (state) => {
      if (state === 'running' && failed++ < failures) throw new Error('offline')

      return { stopped: true }
    })

    await hold.stop()
    hold.go()
    await pass(60_000, 500)
    assert.deepEqual(sent, ['paused chat-a a', ...Array(3).fill('running chat-a a')])
    assert.deepEqual(turns, [1, 2, 2, 2])
  }
})

test('a Continue that did not get through is dropped once the person pauses or stops', async () => {
  for (const newer of ['pause', 'stop']) {
    // The person is quicker than the first answer, or comes between two tries.
    for (const after of [1000, 5500]) {
      const landed: string[] = []
      const { hold, turns, session } = rig(async (state) => {
        if (state === 'running') {
          await wait(5000)
          throw new Error('no answer')
        }
        landed.push(state)

        return { stopped: true }
      })

      await hold.stop()
      hold.go()
      await pass(after, 500)
      if (newer === 'pause') void hold.stop()
      else {
        session(null)
        hold.end()
      }
      await pass(15_000, 500)
      assert.deepEqual(landed, ['paused', newer === 'pause' ? 'paused' : 'ended'])
      assert.deepEqual(turns, [1, 2, 3])
    }
  }
})

test('the end is told once the session is over, paused before or not, and stops the renewal', async () => {
  for (const paused of [false, true]) {
    const { hold, sent, session } = rig(async () => ({ stopped: true }), 10)

    if (paused) await hold.stop()
    session(null)
    hold.end()
    await hold.settled()
    const told = sent.length

    assert.equal(sent.at(-1), 'ended chat-a a')
    await pass(40)
    hold.go()
    hold.end()
    await pass(5)
    assert.equal(sent.length, told)
  }
})

test('the end does not wait for a pause going on, and no renewal follows it', async () => {
  const { hold, sent } = rig(async (state) => {
    if (state === 'paused') await wait(40)

    return { stopped: true }
  }, 10)
  const stopping = hold.stop()

  await pass(25)
  hold.end()
  assert.deepEqual(sent, ['paused chat-a a', 'ended chat-a a'])
  await pass(60)
  await stopping
  assert.equal(sent.length, 2)
})

test('an end that did not get through is told again, for its own session', async () => {
  let failed = 0
  const { hold, sent, session } = rig(async (state) => {
    if (state === 'ended' && failed++ === 0) throw new Error('offline')

    return { stopped: true }
  }, 50)

  hold.end()
  session('b')
  await pass(20)
  assert.deepEqual(sent, ['ended chat-a a', 'ended chat-a a'])
  hold.end()
  await hold.settled()
  assert.equal(sent.at(-1), 'ended chat-b b')
})

test('a pause of the next session neither waits for the old one nor takes its answer', async () => {
  let first = true
  const { hold, sent, session } = rig(async (state) => {
    if (state !== 'paused') return { stopped: true }
    if (!first) return { stopped: true }
    first = false
    await wait(60)

    return { stopped: false }
  })
  const old = assert.rejects(hold.stop())

  await pass(5)
  session(null)
  hold.end()
  session('b')
  // The clock stands still, so the old answer has not come yet.
  await hold.stop()
  await pass(60)
  await old
  hold.go()
  await pass(5)
  assert.deepEqual(sent, [
    'paused chat-a a',
    'ended chat-a a',
    'paused chat-b b',
    'running chat-b b',
  ])
})
