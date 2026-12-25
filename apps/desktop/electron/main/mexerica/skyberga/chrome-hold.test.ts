// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { createChromeHold } from './chrome-hold.ts'

type Body = { state: string; conversationId: string; pauseId: string }

function rig(answer: (state: string) => Promise<unknown>, renewMs?: number) {
  const sent: string[] = []
  let grant: { conversationId: string; sessionId: string } | null = null
  let tell = () => {}
  const hold = createChromeHold(
    (async (method: string, route: string, body: Body) => {
      assert.equal(`${method} ${route}`, 'PUT /mexerica-chrome/hold')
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

  return { hold, sent, session }
}

test('a pause holds Chrome for the conversation of the session, and continuing lets it go', async () => {
  const { hold, sent } = rig(async () => ({ stopped: true }))

  await hold.stop()
  hold.go()
  await wait(5)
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
    await wait(5)
    assert.deepEqual(sent, ['paused chat-a a', 'running chat-a a'])
  }
})

test('a long pause is renewed, and a slow renewal never lands after the release', async () => {
  const landed: string[] = []
  const { hold } = rig(async (state) => {
    if (landed.length > 0 && state === 'paused') await wait(30)
    landed.push(state)

    return { stopped: true }
  }, 10)

  await hold.stop()
  await wait(60)
  hold.go()
  // The release lands behind the renewals already on their way; on a busy machine that takes longer.
  for (let left = 200; left > 0 && !landed.includes('running'); left--) await wait(10)
  await wait(60)
  assert.ok(landed.filter((state) => state === 'paused').length >= 2)
  assert.equal(landed.at(-1), 'running')
  assert.equal(landed.filter((state) => state === 'running').length, 1)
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
    await wait(40)
    hold.go()
    hold.end()
    await wait(5)
    assert.equal(sent.length, told)
  }
})

test('the end does not wait for a pause going on, and no renewal follows it', async () => {
  const { hold, sent } = rig(async (state) => {
    if (state === 'paused') await wait(40)

    return { stopped: true }
  }, 10)
  const stopping = hold.stop()

  await wait(25)
  hold.end()
  assert.deepEqual(sent, ['paused chat-a a', 'ended chat-a a'])
  await stopping
  await wait(60)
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
  await wait(20)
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

  await wait(5)
  session(null)
  hold.end()
  session('b')
  const begun = Date.now()

  await hold.stop()
  assert.ok(Date.now() - begun < 40)
  await old
  hold.go()
  await wait(5)
  assert.deepEqual(sent, [
    'paused chat-a a',
    'ended chat-a a',
    'paused chat-b b',
    'running chat-b b',
  ])
})
