import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MacPidInput } from './mac-pid-input.ts'

const identity = {
  pid: 42,
  bundleId: 'com.apple.TextEdit',
  launchTime: 1234567.25,
  name: 'TextEdit',
}
const call = {
  session: 'one',
  turn: 'turn',
  computerAccess: 'apps' as const,
  tool: 'mac_type_text',
  arguments: { pid: 42, text: 'olá e\u0301' },
}
const signal = () => new AbortController().signal

function adapter(
  options: {
    foreground?: boolean
    target?: typeof identity | null
    result?: (request: Record<string, unknown>) => Record<string, unknown>
  } = {},
) {
  const requests: Record<string, unknown>[] = []
  const device = new MacPidInput(
    () => '/fake/helper',
    () => options.foreground === true,
    async (_path, request) => {
      requests.push(request)
      if (request.operation === 'version') return { ok: true }
      if (request.operation === 'identify') {
        return options.target === null
          ? { ok: false, code: 'PROCESS_NOT_FOUND' }
          : { ok: true, target: options.target ?? identity }
      }

      return options.result?.(request) ?? { ok: true, delivery: 'posted_to_pid' }
    },
  )

  return {
    device,
    requests,
    inputs: () => requests.filter((request) => request.operation === 'input'),
  }
}

test('mac press and text bind delivery to a trusted process identity', async () => {
  const { device, inputs } = adapter()

  assert.equal(device.available(), false)
  assert.equal(await device.refresh(), true)
  const result = await device.run(call, signal(), () => true)

  assert.equal(result.isError, undefined)
  assert.equal(inputs()[0].expectedBundleId, identity.bundleId)
  assert.equal(inputs()[0].expectedLaunchTime, identity.launchTime)
  assert.equal(inputs()[0].mode, 'background')
  assert.equal(inputs()[0].allowActivation, false)
  assert.deepEqual(inputs()[0].action, { kind: 'text', text: 'olá e\u0301' })
  await device.run(
    {
      ...call,
      tool: 'mac_press_key',
      arguments: { pid: 42, key: 'a', modifiers: ['command', 'control', 'option', 'shift'] },
    },
    signal(),
    () => true,
  )
  assert.deepEqual(inputs()[1].action, {
    kind: 'shortcut',
    key: 'a',
    modifiers: ['command', 'control', 'option', 'shift'],
  })
})

test('unknown, sensitive, restricted and browser targets never reach input', async () => {
  for (const target of [
    null,
    { ...identity, pid: 43 },
    { ...identity, bundleId: 'com.apple.Passwords' },
    { ...identity, bundleId: 'com.google.Chrome' },
  ]) {
    const { device, inputs } = adapter({ target })

    assert.equal((await device.run(call, signal(), () => true)).isError, true)
    assert.equal(inputs().length, 0)
  }
  const { device, inputs } = adapter()

  assert.equal(
    (await device.run({ ...call, allowedApps: ['Notes'] }, signal(), () => true)).isError,
    true,
  )
  assert.equal(
    (await device.run({ ...call, arguments: { pid: -1, text: 'x' } }, signal(), () => true))
      .isError,
    true,
  )
  assert.equal(inputs().length, 0)
})

test('fallback needs local permission and an unambiguous no-delivery response', async () => {
  const request = { ...call, arguments: { ...call.arguments, allowForegroundFallback: true } }
  const noDelivery = { ok: false, posted: false, code: 'FOCUS_REQUIRED' }
  const disabled = adapter({ result: () => noDelivery })

  assert.equal((await disabled.device.run(request, signal(), () => true)).isError, true)
  assert.equal(disabled.inputs().length, 1)
  const ambiguous = adapter({ foreground: true, result: () => ({ ...noDelivery, posted: true }) })

  assert.equal((await ambiguous.device.run(request, signal(), () => true)).isError, true)
  assert.equal(ambiguous.inputs().length, 1)
  const enabled = adapter({
    foreground: true,
    result: (input) =>
      input.mode === 'background'
        ? noDelivery
        : {
            ok: true,
            delivery: 'foreground_posted',
            focusChanged: true,
            focusRestored: true,
          },
  })
  const result = await enabled.device.run(request, signal(), () => true)

  assert.equal(result.isError, undefined)
  assert.equal(enabled.inputs()[1].mode, 'foreground')
  assert.equal(enabled.inputs()[1].restoreFocus, true)
})

test('a replaced PID, bad window, missing access or cancellation is never retried', async () => {
  for (const code of [
    'PROCESS_CHANGED',
    'WINDOW_PID_MISMATCH',
    'ACCESSIBILITY_REQUIRED',
    'CANCELLED',
  ]) {
    const { device, inputs } = adapter({
      foreground: true,
      result: () => ({ ok: false, code, posted: false }),
    })
    const result = await device.run(
      {
        ...call,
        arguments: { ...call.arguments, window_id: 17, allowForegroundFallback: true },
      },
      signal(),
      () => true,
    )

    assert.equal(result.isError, true)
    assert.equal(inputs().length, 1)
    assert.equal(inputs()[0].windowId, 17)
  }
})
