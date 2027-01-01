// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { GIVES_UP } from './step-brake.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

const click = (label: string) => ({ action: 'click', role: 'AXButton', label })

async function rig() {
  const mac = fakeMac()
  let count = 0

  mac.front = 'Notes'
  mac.windows.Notes!.controls = [
    { role: 'AXButton', label: 'Continue' },
    {
      role: 'AXButton',
      label: 'Next',
      press: () => mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Page' }),
    },
  ]
  const { controller, steps } = await fakeSession(mac)
  const run = async (asked: object[], turn = 'one') => {
    const id = 'work-' + String(++count)

    steps.start(controller.grant()!, turn, id, readWorkSteps(asked)!)

    return (await steps.wait(id, 60_000))!
  }

  return { mac, run }
}

test('a step that failed is not tried again on the same screen, and is on another one', async () => {
  const { mac, run } = await rig()

  mac.unready = Infinity
  await run([])
  assert.equal((await run([click('Continue')])).repeated, undefined)
  mac.unready = 0
  const again = await run([click('Continue')])

  assert.deepEqual([again.status, again.repeated, again.failures], ['failed', true, 2])
  assert.deepEqual(mac.acted, [])
  mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Ready' })
  await run([])
  await run([click('Continue')])
  assert.equal(mac.acted.length, 1)
})

test('a new request of the person may try it again', async () => {
  const { mac, run } = await rig()

  mac.unready = Infinity
  await run([])
  await run([click('Continue')])
  mac.unready = 0
  await run([], 'two')
  assert.equal((await run([click('Continue')], 'two')).repeated, undefined)
  assert.equal(mac.acted.length, 1)
})

test('calls in a row that do nothing end the request, and one that works starts the count again', async () => {
  const { mac, run } = await rig()
  const fails = async (times: number) => {
    let last

    for (let n = 0; n < times; n++) last = await run([click('Missing ' + String(n))])

    return last?.failures
  }

  assert.equal(await fails(GIVES_UP - 1), GIVES_UP - 1)
  assert.equal((await run([click('Next')])).status, 'done')
  assert.equal(await fails(GIVES_UP), GIVES_UP)
  const acted = mac.acted.length

  assert.equal((await run([click('Next')])).status, 'failed')
  assert.equal(mac.acted.length, acted)
  assert.ok((await run([])).screen)
  assert.equal((await run([click('Next')], 'two')).status, 'done')
})
