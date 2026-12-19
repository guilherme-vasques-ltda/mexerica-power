import assert from 'node:assert/strict'
import { test } from 'node:test'

import { registerBrowserAccess } from '../../mexerica/cua-policy.ts'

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
    { ...identity, bundleId: 'computer.mexerica.desktop' },
    { ...identity, bundleId: 'computer.mexerica.desktop.helper' },
    { ...identity, bundleId: 'com.apple.Passwords' },
    { ...identity, bundleId: 'com.google.Chrome' },
    { ...identity, bundleId: 'com.duckduckgo.macos.browser' },
    { ...identity, bundleId: 'org.torproject.torbrowser' },
    { ...identity, bundleId: 'company.thebrowser.dia' },
    { ...identity, bundleId: 'ai.perplexity.comet' },
    { ...identity, bundleId: 'org.librewolf.librewolf' },
    { ...identity, bundleId: 'net.waterfox.waterfox' },
    { ...identity, bundleId: 'app.zen-browser.zen' },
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

test('foreground text still goes to the PID found by identify', async () => {
  const { device, inputs, requests } = adapter()

  const result = await device.run(
    { ...call, arguments: { text: 'foreground text' } },
    signal(),
    () => true,
  )

  assert.equal(result.isError, undefined)
  assert.equal(requests.find((request) => request.operation === 'identify')?.pid, undefined)
  assert.equal(inputs()[0].pid, identity.pid)
  assert.equal(inputs()[0].mode, 'foreground')
  assert.equal(inputs()[0].directed, true)
})

test('long text receives a bounded delivery budget and keeps the short handshake deadline', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const { device, inputs, requests } = adapter()

  assert.equal((await device.run(call, signal(), () => true)).isError, undefined)
  assert.equal(
    (
      await device.run(
        { ...call, arguments: { pid: 42, text: 'x'.repeat(4096) } },
        signal(),
        () => true,
      )
    ).isError,
    undefined,
  )
  assert.equal(requests.find((request) => request.operation === 'identify')?.deadline, 6100)
  assert.ok(Number(inputs()[0].deadline) > 6100)
  assert.equal(inputs()[1].deadline, 30100)
})

test("with the owner's browser switch on, a browser takes input and the helper is told so (MEP-1241)", async () => {
  registerBrowserAccess(() => true)
  try {
    const chrome = adapter({
      target: { ...identity, bundleId: 'com.google.Chrome', name: 'Chrome' },
    })

    assert.equal((await chrome.device.run(call, signal(), () => true)).isError, undefined)
    assert.equal(chrome.inputs().length, 1)
    assert.equal(chrome.inputs()[0].allowBrowsers, true)
    for (const target of [
      { ...identity, bundleId: 'computer.mexerica.desktop' },
      { ...identity, bundleId: 'com.apple.Passwords' },
    ]) {
      const blocked = adapter({ target })

      assert.equal((await blocked.device.run(call, signal(), () => true)).isError, true)
      assert.equal(blocked.inputs().length, 0)
    }
  } finally {
    registerBrowserAccess(() => false)
  }
  const off = adapter({ target: { ...identity, bundleId: 'com.google.Chrome', name: 'Chrome' } })

  assert.equal((await off.device.run(call, signal(), () => true)).isError, true)
  assert.equal(off.inputs().length, 0)
})
