// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { isBarUpdate } from './host-wire.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'

type Answer = 'yes' | 'no' | 'pause'

const BAR = {
  step: null,
  needs: null,
  hold: false,
  missed: false,
  job: null,
  notch: null,
  home: true,
  halt: 'stopped',
  live: null,
  hearsStop: false,
}

/** A page whose link has Safari ask, in as many calls of one request as there are answers. */
async function run(
  answers: Answer[],
  { site = 'lab.test', other = false, turns = false, seen = false, guarded = false } = {},
) {
  const mac = fakeMac()
  let open = guarded
  let late = !seen
  let pressed = 0
  let closed = 0
  const ask = (now: FakeMac) => {
    open = true
    if (!seen) return
    now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Coming' })
    // It looks done at once, and only then does the question cover the page.
    setTimeout(() => {
      late = true
    }, 700)
  }
  const close = () => {
    closed++
  }

  mac.front = 'Safari'
  mac.guarded = guarded
  mac.windows.Safari!.controls = [{ role: 'AXLink', label: 'Get the bill', press: ask }]
  mac.downloadAsk = () => {
    if (!open || !late) return null
    if (other) return { other: true }

    return {
      site,
      allow: 'Permitir',
      text: `Deseja permitir downloads de “${site}”?`,
      close,
      async press() {
        pressed++
        open = false

        return 'pressed'
      },
    }
  }
  mac.reading = () => {
    if (seen && open && late) mac.blind = 1
  }
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asks: unknown[] = []
  const left = [...answers]

  hold.subscribe((now) => {
    if (!now) return
    asks.push([now.kind, now.to, now.message])
    assert.ok(isBarUpdate({ ...BAR, ending: now }), 'the bar takes it')
    assert.equal(pressed, 0, 'nothing is pressed before the answer')
    hold.shown(now.id, now.check)
    setTimeout(() => (left.shift() === 'yes' ? hold.accept(now.id) : hold.cancel(now.id)), 5)
  })
  const reports = []

  for (const [at] of answers.entries()) {
    const id = randomUUID()
    const click = { action: 'click', role: 'AXLink', label: 'Get the bill' }

    steps.start(
      controller.grant()!,
      turns ? `turn ${String(at)}` : 'turn',
      id,
      readWorkSteps([click])!,
    )
    reports.push(await steps.wait(id, 20_000))
  }

  return { asks, pressed, closed, reports }
}

test('a download waits for a yes on the bar that names the site', async () => {
  const { asks, pressed, closed, reports } = await run(['yes'])

  assert.deepEqual(asks, [['approve', 'Permitir', 'Deseja permitir downloads de “lab.test”?']])
  assert.deepEqual([pressed, closed], [1, 1])
  assert.deepEqual(reports[0]?.download, { site: 'lab.test', allowed: true })
})

test('a long name of a site is asked about too, and whole', async () => {
  const site = 'faturas-e-notas-fiscais-da-empresa.s3.sa-east-1.lab.test'
  const { asks, pressed } = await run(['yes'], { site })

  assert.deepEqual(asks, [['approve', 'Permitir', `Deseja permitir downloads de “${site}”?`]])
  assert.equal(pressed, 1)
})

test('with a no nothing is pressed, and the same request does not ask again', async () => {
  const same = await run(['no', 'yes'])

  assert.deepEqual([same.asks.length, same.pressed], [1, 0])
  assert.deepEqual(same.reports[1]?.download, { site: 'lab.test', allowed: false })
  // In the next request of the person it is asked anew.
  assert.equal((await run(['no', 'yes'], { turns: true })).asks.length, 2)
})

test('it is asked too after a click that was seen to work', async () => {
  const { asks, pressed, reports } = await run(['yes'], { seen: true })

  assert.deepEqual([asks.length, pressed], [1, 1])
  assert.equal(reports[0]?.steps[0]?.status, 'done')
  assert.equal(reports[0].download?.allowed, true)
})

test('any other question of Safari is left to the person', async () => {
  const { asks, pressed, reports } = await run(['yes'], { other: true })

  assert.deepEqual([asks, pressed], [[], 0])
  assert.equal(reports[0]?.asksPerson, true)
  assert.equal(reports[0].download, undefined)
})

test('in a protected place nothing is read, asked or pressed, and the site is told to no one', async () => {
  const { asks, pressed, reports } = await run(['yes'], { guarded: true })

  assert.deepEqual([asks, pressed], [[], 0])
  assert.equal(reports[0]?.steps.at(-1)?.reason, 'protected_app')
  assert.equal(reports[0].download, undefined)
})
