// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

const item = { role: 'AXMenuItem', label: 'Desktop' }
const pick = [{ action: 'click', ...item }]

for (const [name, leavesMs, items] of [
  ['a menu that leaves late is not in the screen given back', 600, 0],
  ['a menu that stays is told as it is', Infinity, 1],
] as const)
  test(name, async () => {
    const mac = fakeMac()
    let gone = Infinity

    mac.front = 'Notes'
    mac.windows.Notes!.controls = [
      { role: 'AXButton', label: 'Save' },
      {
        ...item,
        press: () => {
          mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Desktop chosen' })
          gone = performance.now() + leavesMs
        },
      },
    ]
    mac.reading = () => {
      if (performance.now() < gone) return
      const notes = mac.windows.Notes!

      notes.controls = notes.controls.filter(({ role }) => role !== 'AXMenuItem')
    }
    const { controller, steps } = await fakeSession(mac)

    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(pick)!)
    const report = await steps.wait('work', 30_000)

    assert.equal(report?.status, 'done')
    assert.equal(report.screen?.controls.filter(({ role }) => role === 'AXMenuItem').length, items)
  })
