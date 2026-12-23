// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { createChromeHold } from './chrome-hold.ts'

const work = { teamId: 'team', conversationId: 'chat' }

function rig(answer: (held: boolean) => Promise<unknown>, renewMs?: number) {
  const sent: unknown[] = []
  let active: typeof work | null = work
  const hold = createChromeHold(
    (async (method: string, route: string, body: typeof work & { held: boolean }) => {
      assert.equal(`${method} ${route}`, 'PUT /mexerica-chrome/hold')
      assert.deepEqual(body, { ...work, held: body.held })
      sent.push(body.held)

      return answer(body.held)
    }) as Parameters<typeof createChromeHold>[0],
    () => active,
    renewMs,
  )

  return {
    hold,
    sent,
    leave: () => {
      active = null
    },
  }
}

test('a pause holds Chrome, and continuing lets it go even after the session is over', async () => {
  const { hold, sent, leave } = rig(async () => ({ stopped: true }))

  await hold.stop()
  leave()
  hold.go()
  hold.go()
  await wait(5)
  assert.deepEqual(sent, [true, false])
  await hold.stop()
  assert.deepEqual(sent, [true, false])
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
    assert.deepEqual(sent, [true, false])
  }
})

test('a long pause is renewed, and a slow renewal never lands after the release', async () => {
  const landed: boolean[] = []
  const { hold } = rig(async (held) => {
    if (landed.length > 0 && held) await wait(30)
    landed.push(held)

    return { stopped: true }
  }, 10)

  await hold.stop()
  await wait(60)
  hold.go()
  await wait(120)
  assert.ok(landed.filter(Boolean).length >= 2)
  assert.equal(landed.at(-1), false)
  assert.equal(landed.filter((held) => !held).length, 1)
})
