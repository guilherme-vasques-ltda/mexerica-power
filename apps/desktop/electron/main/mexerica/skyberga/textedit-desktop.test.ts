// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

async function atSaveSheet(bundle = 'com.apple.TextEdit') {
  const mac = fakeMac()
  const window = mac.windows.Notes!
  let desktop = false

  Object.assign(window, {
    app: 'TextEdit',
    bundle,
    title: 'Sample document',
    controls: [
      { role: 'AXSheet' },
      {
        role: 'AXTextField',
        label: 'Save As:',
        automation_id: 'saveAsNameTextField',
        inside: 0,
      },
      { role: 'AXButton', label: 'Save', inside: 0 },
    ],
  })
  window.key = () => {
    desktop = true
    window.controls.push({ role: 'AXStaticText', label: 'Desktop', inside: 0 })
  }
  mac.front = 'Notes'
  const { controller, steps, hold } = await fakeSession(mac)
  const notices = new Map<string, string>()

  hold.subscribe((notice) => {
    if (notice) notices.set(notice.id, notice.kind)
  })
  const run = (input: object[]) => {
    steps.start(controller.grant()!, 'sample-request', 'sample-work', readWorkSteps(input)!)

    return steps.wait('sample-work', 12_000)
  }

  return { run, mac, window, notices, hold, atDesktop: () => desktop }
}

const fileName = { action: 'type', role: 'AXTextField', label: 'Save As:', text: 'Sample file' }

for (const keys of ['cmd+shift+d', 'shift+cmd+d']) {
  for (const typedFirst of [false, true]) {
    test(`TextEdit chooses the Desktop with ${keys}${typedFirst ? ' after naming the file' : ''}`, async () => {
      const { run, mac, window, notices, atDesktop } = await atSaveSheet()
      const shortcut = { action: 'keys', keys }
      const result = await run(typedFirst ? [fileName, shortcut] : [shortcut])

      assert.equal(result?.status, 'done')
      assert.deepEqual(result.marks, [])
      assert.deepEqual([...notices.values()], [])
      assert.equal(atDesktop(), true)
      assert.equal(window.controls[1]?.value, typedFirst ? 'Sample file' : undefined)
      assert.deepEqual(mac.acted, [
        ...(typedFirst ? ['TextEdit:type_text:Save As:'] : []),
        `TextEdit:${keys}`,
      ])
      assert.equal(result.steps.at(-1)?.saved, undefined)
    })
  }
}

for (const mode of ['unknown app', 'wrong sheet', 'explicit send', 'terminal']) {
  test(`the key does not navigate without a verified TextEdit save sheet: ${mode}`, async () => {
    const bundle =
      mode === 'unknown app'
        ? 'com.example.editor'
        : mode === 'terminal'
          ? 'com.apple.Terminal'
          : undefined
    const { run, mac, window, notices, atDesktop } = await atSaveSheet(bundle)

    if (mode === 'wrong sheet') delete window.controls[1]!.automation_id
    const shortcut = {
      action: 'keys',
      keys: 'cmd+shift+d',
      ...(mode === 'explicit send' && { ends: 'send' }),
    }

    assert.equal((await run([shortcut]))?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual([...notices.values()], [])
    assert.equal(atDesktop(), false)
    assert.deepEqual(mac.acted, [])
  })
}

test('an unchanged TextEdit sheet still does not take the shortcut from a secure field', async () => {
  const { run, mac, notices, atDesktop } = await atSaveSheet()

  mac.focusRole = () => 'AXSecureTextField'
  const result = await run([{ action: 'keys', keys: 'shift+cmd+d' }])

  assert.equal(result?.steps.at(-1)?.reason, 'locked')
  assert.deepEqual([...notices.values()], [])
  assert.equal(atDesktop(), false)
  assert.deepEqual(mac.acted, [])
})

for (const changed of ['window', 'sheet']) {
  test(`TextEdit refuses the shortcut if the ${changed} changes after typing the name`, async () => {
    const { run, mac, window, notices, atDesktop } = await atSaveSheet()
    let value: string | undefined

    Object.defineProperty(window.controls[1]!, 'value', {
      get: () => value,
      set(next: string) {
        value = next
        if (changed === 'window') window.id++
        else delete window.controls[1]!.automation_id
      },
    })
    const result = await run([fileName, { action: 'keys', keys: 'cmd+shift+d' }])

    assert.equal(result?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(value, 'Sample file')
    assert.deepEqual([...notices.values()], [])
    assert.equal(atDesktop(), false)
    assert.ok(!mac.acted.includes('TextEdit:cmd+shift+d'))
  })
}

test('TextEdit does not turn an explicitly marked send into navigation', async () => {
  const { run, mac, hold, notices, atDesktop } = await atSaveSheet()

  hold.subscribe((notice) => {
    if (notice) hold.cancel(notice.id)
  })
  const result = await run([
    { action: 'keys', keys: 'cmd+shift+d', ends: 'send', to: 'Sample document' },
  ])

  assert.equal(result?.status, 'cancelled')
  assert.deepEqual([...notices.values()], ['send'])
  assert.equal(atDesktop(), false)
  assert.deepEqual(mac.acted, [])
})
