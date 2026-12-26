// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { finishSave } from './save-sheet.ts'
import { effectRecord, stepReport } from './step-left.ts'
import { readWorkSteps, saves, shortcutAt } from './work-step.ts'

const sheet = {
  window: { bundleId: 'com.apple.TextEdit', appPid: 42, windowId: 23, identity: 'sheet' },
  content: null,
}
const file = { what: 'file', to: 'notes' }
const button = { action: 'click', role: 'AXButton', label: 'Save' }
const enter = { action: 'keys', keys: 'return' }
const parse = (action: object, place = sheet) =>
  shortcutAt(readWorkSteps([action])![0]!, () => place)

test('a named save in TextEdit can finish by button or Return, never by Cancel or a send', () => {
  for (const action of [button, enter]) {
    const step = parse({ ...action, ...file })

    assert.equal(saves(step), true)
    assert.equal(saves(parse(action)), false)
    assert.equal(saves(parse({ ...action, ...file, ends: 'send' })), false)
  }
  assert.equal(saves(parse({ ...button, ...file, label: 'Cancel' })), false)
  assert.equal(
    saves(
      parse(
        { ...button, ...file },
        { ...sheet, window: { ...sheet.window, bundleId: 'com.apple.Safari' } },
      ),
    ),
    false,
  )
})

test('an uncertain click cannot be repeated as Return on the same save sheet', () => {
  const record = effectRecord(new Map())
  const click = parse({ ...button, ...file })
  const key = parse({ ...enter, ...file })

  record.add(click, sheet)
  assert.equal(record.block([key], 0, sheet, false)?.reason, 'already_handled')
})

test('only a confirmed named write on the Desktop reports its destination', async () => {
  const step = parse({ ...button, ...file })

  for (const desktop of [true, false]) {
    let surface = sheet.window
    const result = await finishSave(
      file.to,
      sheet.window,
      async () => {
        surface = { ...sheet.window, windowId: 24 }

        return { sent: true, outcome: toolDone }
      },
      () => ({ kind: 'allowed', surface }),
      async (target) =>
        target.windowId === 23 ? '24' : desktop ? 'file:mark:desktop' : 'file:mark',
      new AbortController().signal,
    )
    const proof = { sentItem: false, savedOnDesktop: result.savedOnDesktop }
    const report = stepReport(step, 0, performance.now(), 'done', undefined, proof)

    assert.equal(report.saved, true)
    assert.equal(report.savedOnDesktop, desktop ? true : undefined)
    assert.equal(stepReport(step, 0, 0, 'uncertain', undefined, proof).savedOnDesktop, undefined)
    assert.equal(
      stepReport(parse(button), 0, 0, 'done', undefined, proof).savedOnDesktop,
      undefined,
    )
  }
})

test('a slow first save waits for the original document without clicking again', async (t) => {
  let elapsed = 0

  t.mock.method(performance, 'now', () => elapsed)
  for (const trial of ['late', 'other', 'never']) {
    elapsed = 0
    let sends = 0
    let reads = 0
    const result = await finishSave(
      file.to,
      sheet.window,
      async () => {
        sends++

        return { sent: true, outcome: refused('unconfirmed') }
      },
      () => {
        const other = trial === 'other' && reads === 1
        const surface = sends ? { ...sheet.window, windowId: other ? 25 : 24 } : sheet.window

        return { kind: 'allowed', surface }
      },
      async (target) => {
        if (target.windowId === 23) return '24'
        assert.equal(target.windowId, 24)
        reads++
        elapsed += 18_000

        return reads > 1 && trial !== 'never' ? 'file:mark:desktop' : null
      },
      new AbortController().signal,
    )

    assert.equal(sends, 1)
    assert.equal(result.outcome.ok, trial === 'late', trial)
    assert.equal(result.savedOnDesktop, trial === 'late' ? true : undefined)
    assert.equal(reads, trial === 'other' ? 1 : 2, trial)
  }
})

test('a save needs the name on the sheet, its parent document and a fresh write', async () => {
  for (const mode of ['saved', 'wrong name', 'another document', 'no write', 'interrupted']) {
    const abort = new AbortController()
    let sends = 0
    let reads = 0
    const send = async () => {
      sends++
      if (mode === 'interrupted') abort.abort()

      return { sent: true, outcome: mode === 'saved' ? refused('unconfirmed') : toolDone }
    }
    const front = () => {
      const windowId = mode === 'another document' ? 25 : 24

      if (sends && mode === 'another document') abort.abort()

      return {
        kind: 'allowed' as const,
        surface: sends ? { ...sheet.window, windowId } : sheet.window,
      }
    }
    const result = await finishSave(
      file.to,
      sheet.window,
      send,
      front,
      async (target, _, save) => {
        assert.equal(save?.name, file.to)
        if (target.windowId === 23) return mode === 'wrong name' ? null : '24'
        assert.equal(target.windowId, 24)
        assert.ok(save?.since)
        reads++
        if (mode === 'no write') abort.abort()

        return mode === 'saved' ? 'mark' : null
      },
      abort.signal,
    )

    assert.equal(sends, mode === 'wrong name' ? 0 : 1)
    assert.equal(reads, mode === 'saved' || mode === 'no write' ? 1 : 0)
    assert.equal(result.outcome.ok, mode === 'saved')
    assert.equal(result.sent, sends === 1)
  }
})
