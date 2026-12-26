// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectRecord } from './step-left.ts'
import { readWorkSteps, saves, shortcutAt } from './work-step.ts'

const sheet = {
  window: { bundleId: 'com.apple.TextEdit', appPid: 42, windowId: 23, identity: 'sheet' },
  content: null,
}
const file = { what: 'file', to: 'notes' }
const button = { action: 'click', role: 'AXButton', label: 'Save' }
const enter = { action: 'keys', keys: 'return' }
const parse = (action: object, place = sheet) =>
  shortcutAt(readWorkSteps([action],)![0]!, () => place)

test('a named save in TextEdit can finish by button or Return, never by Cancel or a send', () => {
  for (const action of [button, enter]) {
    const step = parse({ ...action, ...file })

    assert.equal(saves(step), true)
    assert.equal(saves(parse(action)), false)
    assert.equal(saves(parse({ ...action, ...file, ends: 'send' })), false)
  }
  assert.equal(saves(parse({ ...button, ...file, label: 'Cancel' })), false)
  assert.equal(saves(parse({ ...button, ...file }, { ...sheet, window: { ...sheet.window, bundleId: 'com.apple.Safari' } })), false)
})

test('an uncertain click cannot be repeated as Return on the same save sheet', () => {
  const record = effectRecord(new Map())
  const click = parse({ ...button, ...file })
  const key = parse({ ...enter, ...file })

  record.add(click, sheet)
  assert.equal(record.block([key], 0, sheet, false)?.reason, 'already_handled')
})
