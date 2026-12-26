import assert from 'node:assert/strict'
import { fakeMac, fakeSession } from '../../../electron/main/mexerica/skyberga/fake-mac.ts'
import { readWorkSteps } from '../../../electron/main/mexerica/skyberga/work-step.ts'

const click = (label, extra = {}) => ({ action: 'click', role: 'AXButton', label, ...extra })
const keys = (keys) => ({ action: 'keys', keys })
const cases = [
  ['quantity', 'Notes', click('Increase quantity')],
  ['create', 'Notes', click('Create')],
  ['manual', 'Notes', click('Add')],
  ['bold', 'Notes', keys('cmd+b')],
  ['duplicate', 'Notes', keys('cmd+d')],
  ['save', 'Notes', keys('cmd+s')],
  ['delete', 'Notes', click('Delete', { ends: 'delete' })],
  ['message', 'Messenger', click('Deliver', { ends: 'send', what: 'message', to: 'Bia' })],
  ['submit', 'Safari', click('Send form', { ends: 'send', what: 'form' })],
  ['purchase', 'Safari', click('Buy now')],
]
for (const [name, app, step] of cases) {
  const mac = fakeMac()
  mac.front = app
  const { work, controller, steps, purchase } = await fakeSession(mac, {holdMs: 5})
  const record = () => {
    mac.sent.push(name)
    if (mac.sent.length === 1) {
      if (name === 'manual') work.pause()
      else controller.revokeOnDisconnect()
    }
  }
  const win = mac.windows[app]
  if (step.action === 'keys') win.key = record
  else {
    win.controls = win.controls.filter(c => c.role !== 'AXButton')
    win.controls.push({role: 'AXButton', label: step.label, press: record})
  }
  if (name === 'purchase') purchase.asked('buy this book')
  const run = async (id, raw) => {
    const list = readWorkSteps(raw)
    assert.ok(list)
    const result = steps.start(controller.grant(), 'original-turn', id, list)
    assert.ok(result)
    return steps.wait(id, 5000)
  }
  const first = await run('original', [step])
  await work.comeBack()
  if (name === 'manual') {
    assert.equal(work.paused(), true)
    assert.equal(await work.resume(), true)
  }
  const lookup = await run('original', [step])
  const screen = await run('read', [])
  const before = mac.sent.length
  const again = await run('another', [step])
  console.log('EFFECT', name, 'mark', readWorkSteps([step])[0].ends, 'first', first.status, first.steps.at(-1)?.reason, 'sameID', lookup.status, 'screen', screen.screen?.app, 'before', before, 'newID', again.status, again.steps.at(-1)?.reason, 'after', mac.sent.length)
  assert.equal(before, 1)
  assert.equal(screen.screen?.app, app)
  assert.equal(lookup.status, first.status)
  const repeated = process.argv[2] === 'cut' && ['quantity','create','manual','bold','duplicate'].includes(name)
  assert.equal(mac.sent.length, repeated ? 2 : 1)
  if (!repeated) assert.equal(again.steps.at(-1)?.reason, 'already_handled')
}
