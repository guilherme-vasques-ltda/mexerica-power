// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { causeIn } from './step-cause.ts'
import { readWorkSteps } from './work-step.ts'

type Window = Parameters<typeof causeIn>[0]
type Part = Partial<Window['nodes'][number]>

const at = (x: number, y: number, width = 100, height = 20) => ({ x, y, width, height })
const button = (label: string, more: Part = {}): Part => ({ role: 'AXButton', label, ...more })
const why = (parts: Part[], label = 'Save', cut?: true) =>
  causeIn(
    {
      cut,
      nodes: parts.map((part, index) => ({ index, parent_index: null, ...part })),
    } as Window,
    'AXButton',
    label,
  )

test('the window says why a control was not found', () => {
  assert.equal(why([button('Cancel')]), 'gone')
  assert.equal(why([button('Save'), button('Save')]), 'alike')
  assert.equal(why([button('Save', { enabled: false })]), 'off')
  assert.equal(why([button('Save', { role: 'AXLink' })]), 'other_role')
  assert.equal(
    why([
      button('Save', { frame: at(50, 50) }),
      { role: 'AXSheet', label: '', frame: at(0, 0, 300, 300) },
    ]),
    'covered',
  )
})

test('it says nothing when the control is there, or may be in the part that was not read', () => {
  const sheet = { role: 'AXSheet', label: '', frame: at(0, 0, 300, 300) }

  assert.equal(why([button('Save')]), undefined)
  // A button of the sheet itself.
  assert.equal(why([sheet, button('Save', { frame: at(50, 50), parent_index: 0 })]), undefined)
  assert.equal(why([button('Cancel')], 'Save', true), undefined)
  assert.equal(why([button('Save', { role: 'AXLink' })], 'Save', true), undefined)
  assert.equal(why([button('Cancel')], ''), undefined)
})

test('a list that stops tells the cause with its last step', async () => {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = [{ role: 'AXButton', label: 'Cancel' }]
  mac.front = 'Safari'
  const { steps, controller } = await fakeSession(mac, { bar: false })
  const run = async (label: string) => {
    const id = randomUUID()
    const list = readWorkSteps([{ action: 'click', role: 'AXButton', label, what: 'other' }])!

    steps.start(controller.grant()!, 'turn', id, list)

    return (await steps.wait(id, 20_000))?.steps.at(-1)
  }
  const gone = await run('Next page')

  assert.deepEqual([gone?.status, gone?.cause], ['failed', 'gone'])
  const done = await run('Cancel')

  assert.equal(done?.cause, undefined)
})
