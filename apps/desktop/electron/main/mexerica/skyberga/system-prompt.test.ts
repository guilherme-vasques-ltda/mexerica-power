// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

const ASKS = 'Allow downloads on “lab.test”?'

async function run(press: boolean, systemPrompt?: string) {
  const mac = fakeMac()

  mac.front = 'Safari'
  mac.windows.Safari!.controls = [
    {
      role: 'AXLink',
      label: 'Get the bill',
      press: (now) => {
        if (press) now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Here it is' })
      },
    },
  ]
  if (systemPrompt !== undefined) mac.systemPrompt = systemPrompt
  const { steps, controller } = await fakeSession(mac, { bar: false })
  const id = randomUUID()
  const click = { action: 'click', role: 'AXLink', label: 'Get the bill' }

  steps.start(controller.grant()!, 'turn', id, readWorkSteps([click])!)

  return steps.wait(id, 20_000)
}

test('a step nobody saw work says what macOS is asking the person', async () => {
  const report = await run(false, ASKS)

  assert.equal(report?.steps[0]?.status, 'unconfirmed')
  assert.equal(report.systemPrompt, ASKS)
  assert.equal((await run(false, ''))?.systemPrompt, '')
})

test('with no question of macOS, or after a step seen to work, nothing is said of one', async () => {
  assert.equal((await run(false))?.systemPrompt, undefined)
  const done = await run(true, ASKS)

  assert.equal(done?.steps[0]?.status, 'done')
  assert.equal(done.systemPrompt, undefined)
})
