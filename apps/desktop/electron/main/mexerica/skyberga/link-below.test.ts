// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A link further down its page than the window shows: the page is brought to it, and it is pressed once.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { wayTo } from './out-of-view.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

const LINK = { action: 'click', role: 'AXLink', label: 'Contact' }
const SCROLL = { action: 'window_scroll', direction: 'down', amount: 10 }

async function page(y: number, turn = 200) {
  const mac = fakeMac()
  const window = mac.windows.Safari!
  let pressed = 0

  mac.front = 'Safari'
  window.tab = 'helper:1:1'
  window.controls = [
    { role: 'AXWebArea', label: 'Store' },
    {
      role: 'AXStaticText',
      label: 'Welcome',
      inside: 0,
      frame: { x: 10, y: 20, width: 90, height: 20 },
    },
    {
      role: 'AXLink',
      label: 'Contact',
      inside: 0,
      frame: { x: 10, y, width: 90, height: 20 },
      press: () => {
        pressed++
        window.controls.push({ role: 'AXStaticText', label: 'Write to us', inside: 0 })
      },
    },
  ]
  window.key = (_, what, amount = 0) => {
    if (what === 'scroll')
      for (const { frame } of window.controls) if (frame) frame.y -= amount * turn
  }
  const { controller, steps } = await fakeSession(mac)

  return {
    mac,
    window,
    pressed: () => pressed,
    async run(...asked: object[]) {
      const id = randomUUID()

      steps.start(controller.grant()!, 'turn', id, readWorkSteps(asked)!)

      return (await steps.wait(id, 60_000))!
    },
  }
}

for (const [where, y] of [
  ['in view', 100],
  ['below', 2400],
] as const)
  test(`a link ${where} is pressed once as the first step of a call`, async () => {
    const { pressed, run } = await page(y)

    await run()
    assert.equal((await run(LINK)).status, 'done')
    assert.equal(pressed(), 1)
  })

test('a link past the start of a long page is found, and only that click reads the page whole', async () => {
  const { mac, window, pressed, run } = await page(2400)

  window.short = 2
  await run()
  const reads = mac.whole

  assert.equal((await run(LINK)).status, 'done')
  assert.equal(pressed(), 1)
  assert.ok(mac.whole > reads)
  window.controls.splice(1, 1)
  const before = mac.whole

  await run({ action: 'click', role: 'AXLink', label: 'Contact' })
  assert.equal(pressed(), 2)
  assert.equal(mac.whole, before)
})

test('a control drawn as a sliver at the edge of its page is out of view', () => {
  const node = (index: number, y: number, height: number, role = 'AXStaticText') => ({
    index,
    parent_index: index ? 0 : null,
    depth: index ? 1 : 0,
    role,
    enabled: true,
    frame: { x: 0, y, width: 90, height },
  })
  const area = node(0, 100, 500, 'AXWebArea')
  const rows = [1, 2, 3, 4].map((at) => node(at, 100 + at * 20, 20))
  const below = [5, 6, 7, 8, 9, 10].map((at) => node(at, 599, 1))
  const above = [5, 6].map((at) => node(at, 100, 1))
  const frame = { x: 0, y: 30, width: 900, height: 570 }
  const near = wayTo(below[1]!, [area, ...rows, ...below], frame)
  const far = wayTo(below[5]!, [area, ...rows, ...below], frame)

  assert.deepEqual([near?.way, far?.way], ['down', 'down'])
  assert.ok(near!.gap < far!.gap)
  assert.equal(wayTo(above[0]!, [area, ...above, ...rows], frame)?.way, 'up')
  assert.equal(wayTo(rows[3]!, [area, ...rows, ...below], frame), undefined)
})

test('a link many scrolls away, which only shows how much is before it, is reached', async () => {
  const { window, pressed, run } = await page(0)
  const edge = 599
  const rows = Array.from({ length: 900 }, (_, at) => ({
    role: 'AXStaticText',
    label: 'Row ' + at,
  }))
  const link = window.controls[2]!
  let top = 0
  const draw = () => {
    window.controls.forEach((one, at) => {
      if (!at) return
      const y = at * 30 - top

      one.frame = {
        x: 10,
        width: 90,
        ...(y > edge - 20 ? { y: edge, height: 1 } : { y, height: 20 }),
      }
    })
  }

  window.controls = [
    { ...window.controls[0]!, frame: { x: 0, y: 0, width: 900, height: edge + 1 } },
    ...rows.map((row) => ({ ...row, inside: 0 })),
    link,
  ]
  draw()
  window.key = (_, what, amount = 0) => {
    if (what !== 'scroll') return
    top += amount * 200
    draw()
  }
  await run()
  assert.equal((await run(LINK)).status, 'done')
  assert.equal(pressed(), 1)
})

test('a page that does not move leaves the link alone', async () => {
  const { pressed, run } = await page(2400, 0)

  await run()
  assert.deepEqual([(await run(LINK)).steps[0]?.reason, pressed()], ['target_changed', 0])
})

test('a link that failed is tried again after the page was scrolled in another call', async () => {
  const { window, pressed, run } = await page(2400, 0)
  const { key } = window

  await run()
  await run(LINK)
  window.key = (mac, what) => key?.(mac, what, 0)
  for (const { frame } of window.controls) if (frame) frame.y -= 2000
  await run(SCROLL)
  const again = await run(LINK)

  assert.deepEqual([again.status, again.repeated, pressed()], ['done', undefined, 1])
})
