// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { describeAction } from './action-description.ts'
import { exactAttachment } from './browser-attachment.ts'
import { createBrowserHost } from './browser-host.ts'
import { controlIdentityOf } from './control-identity.ts'
import type { CuaHost } from '../../local-runtime/cua-host.ts'

const grant = {
  userId: 'owner',
  deviceId: 'mac',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
} as const
const origin = 'https://example.test'
const url = origin + '/'
const tab = { active: true, tab_id: 'tab', url }
const binding = {
  status: 'ok',
  mode: 'bind',
  binding_quality: 'exact',
  binding_route: 'native_cdp_window',
  endpoint_access_class: 'driver_owned',
  endpoint_transport: 'dev_tools_active_port',
  mutation_allowed: true,
  target_id: 'target',
  tabs: [tab],
}

test('ambiguous windows, heuristic bindings, external profiles and cross-origin tabs fail closed', () => {
  for (const patch of [
    { pid: 123 },
    { window_id: 12 },
    { binding_quality: 'heuristic' },
    { binding_route: 'title' },
    { endpoint_access_class: 'external' },
    { tabs: [] },
    { tabs: [tab, tab] },
    { tabs: [{ ...tab, active: false }] },
    { tabs: [{ ...tab, url: 'https://example.test.invalid/' }] },
  ])
    assert.equal(exactAttachment(762, 9, origin, { ...binding, ...patch }), null)
})

async function setup(t: TestContext, initial = false, typing?: string) {
  let root = ''
  const child = { pid: 761, exitCode: null as number | null, signalCode: null }
  const state = {
    pid: 762,
    windowId: 9,
    url: initial ? 'about:blank' : url,
    tab: 'tab',
    target: 'target',
    mutation: true,
    port: 1234,
    label: 'Probe button',
    current: true,
    queued: true,
    writes: 0,
    binds: 0,
    verified: true,
    page: '',
    typing: Boolean(typing),
    ready: 'ok',
    attributes: [] as string[],
    copies: 1,
    leaves: false,
    methods: [] as string[],
  }
  const result = (value: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
  const host = createBrowserHost({
    current: () => state.current,
    inspect: async () =>
      child.exitCode === null
        ? [{ pid: 762, parent: 761, command: 'Google Chrome --user-data-dir=' + root + '/private' }]
        : [],
    prove: () => ({
      profile: root + '/private',
      port: state.port,
      socketPath: '/devtools/browser/id',
    }),
    surface: () => ({
      appPid: state.pid,
      windowId: state.windowId,
      identity: 'chrome',
      bundleId: 'com.google.Chrome',
      appName: 'Google Chrome',
      category: 'ordinary',
      windowTitle: 'Test',
      focused: true,
    }),
    launch(directory) {
      root = directory

      return {
        child: child as CuaHost['child'],
        close: async () => {
          child.exitCode = 0
        },
        run: async (call, _signal, _elicit, allowed = () => true) => {
          if (call.tool === 'browser_prepare')
            return result({
              status: 'ok',
              prepared_pid: 762,
              endpoint_ownership: { method: 'spawned_by_driver', owner_pid: 762 },
            })
          if (call.tool === 'get_browser_state') {
            assert.ok(allowed())
            const { refresh_target_id: known, ...window } = call.arguments as Record<
              string,
              unknown
            >

            assert.deepEqual(window, { session: 'session', pid: 762, window_id: 9 })
            state.binds++

            return result({
              ...binding,
              // The driver names a tab again on every bind that does not say which one it refreshes.
              target_id: state.binds === 1 || known === 'target' ? state.target : 'renamed',
              mutation_allowed: state.mutation,
              tabs: [{ ...tab, tab_id: state.tab, url: state.url }],
            })
          }
          if (!allowed()) return { isError: true, content: [] }
          assert.equal(call.tool, 'browser_cdp')
          const { method, params, ...bound } = call.arguments as {
            method: string
            params: Record<string, unknown>
          }

          assert.deepEqual(bound, { session: 'session', tab_id: 'tab', target_id: 'target' })
          const cdp = (value: unknown) => result({ status: 'ok', nav_epoch: 1, result: value })

          state.methods.push(method)
          switch (method) {
            case 'Page.getFrameTree':
              return cdp({ frameTree: { frame: { url: state.page || state.url } } })
            case 'Accessibility.getFullAXTree':
              return cdp({
                nodes: Array.from({ length: state.copies }, (_, index) => ({
                  role: { value: state.typing ? 'textbox' : 'button' },
                  name: { value: state.label },
                  backendDOMNodeId: 4 + index,
                })),
              })
            case 'DOM.describeNode':
              assert.deepEqual(params, { backendNodeId: 4 })

              return cdp({
                node: {
                  nodeName: state.typing ? 'INPUT' : 'BUTTON',
                  attributes: state.attributes,
                },
              })
            case 'DOM.resolveNode':
              return cdp({ object: { objectId: 'object' } })
            case 'DOM.focus':
              return cdp({})
            case 'Input.insertText':
              state.writes++
              assert.deepEqual(params, { text: 'hello' })

              return cdp({})
            case 'Input.dispatchKeyEvent':
              return cdp({})
            case 'Page.navigate':
              state.writes++
              assert.deepEqual(params, { url })
              state.url = url

              return cdp({ frameId: 'main' })
            case 'Runtime.callFunctionOn': {
              assert.equal(params.objectId, 'object')
              if (!state.typing) {
                state.writes++
                if (state.leaves)
                  return result({ status: 'ok', nav_epoch: 2, interrupted_by_navigation: true })

                return cdp({ result: { value: { status: 'ok', changed: state.verified } } })
              }
              // Before the text it says whether the field can take it, after it whether it shows.
              const before = state.writes === 0

              return cdp({
                result: {
                  value: before
                    ? { status: state.ready, line: true, already: !state.verified }
                    : state.verified,
                },
              })
            }
            default:
              throw new Error('unexpected ' + method)
          }
        },
      }
    },
  })

  t.after(async () => {
    assert.equal(await host.browser.interrupt(), true)
  })
  const signal = new AbortController().signal
  const attached = await host.prepareBrowser(grant, origin, signal)

  assert.ok(attached)
  const overlay = skybergaFixtures.observing.overlay!
  const target = {
    ...overlay,
    appPid: 762,
    windowId: 9,
    semantic: {
      ...overlay.semantic,
      role: typing ? 'AXTextField' : 'AXButton',
      redactedLabel: state.label,
    },
  }
  const intent = {
    grant,
    requestId: 'one',
    target,
    browser: attached.browser,
    action: 'browser_click' as const,
    args: {},
  }
  const control = controlIdentityOf({ label: state.label })

  assert.equal(host.browser.beforeWrite({ ...intent, target: { ...target, appPid: 888 } }), false)
  assert.equal(host.browser.beforeWrite({ ...intent, target: { ...target, windowId: 88 } }), false)
  const navigate = {
    ...intent,
    action: 'browser_navigate' as const,
    args: { url },
    target: { ...target, semantic: { ...target.semantic, role: 'AXWindow', redactedLabel: '' } },
  }

  if (initial) {
    assert.equal(isActionIntent(intent), false)
    assert.equal(host.browser.beforeWrite(intent), false)
    assert.equal(isActionIntent({ ...navigate, args: { url: url + 'other' } }), false)
    assert.equal(isActionIntent(navigate), true)
    assert.equal(describeAction(navigate), 'Abrir example.test no Chrome isolado')
  }
  const prepared = host.prepare(
    initial
      ? navigate
      : typing
        ? { ...intent, action: 'browser_type' as const, args: { text: typing } }
        : intent,
    signal,
    performance.now() + 1000,
    control,
  )

  assert.ok(prepared)

  return { state, prepared, signal, host, browser: attached.browser, intent }
}

test('only the supervised process and the freshly bound tab can receive one verified click', async (t) => {
  const { state, prepared, signal } = await setup(t)
  const receipt = await prepared.write(() => true)

  assert.equal(await prepared.verify(receipt, signal), 'verified')
  assert.equal(await prepared.write(() => true), null)
  assert.equal(state.writes, 1)
})

for (const patch of [
  { pid: 800 },
  { windowId: 18 },
  { tab: 'other' },
  { target: 'other' },
  { mutation: false },
  { port: 9000 },
  { label: 'Replacement' },
  { current: false },
  { queued: false },
]) {
  test('no dispatch after a change of ' + Object.keys(patch)[0], async (t) => {
    const { state, prepared, signal } = await setup(t)

    Object.assign(state, patch)
    let checks = 0
    const receipt = await prepared.write(() => ++checks === 1 || state.queued)

    assert.equal(state.writes, 0)
    assert.equal(await prepared.verify(receipt, signal), 'not_dispatched')
  })
}

test('an unconfirmed browser effect stays uncertain', async (t) => {
  const { state, prepared, signal } = await setup(t)

  state.verified = false
  const receipt = await prepared.write(() => true)

  assert.deepEqual(await prepared.verify(receipt, signal), {
    verification: 'unknown',
    evidence: {},
  })
  assert.equal(state.writes, 1)
})

test('a click that leaves the page stays uncertain and is not sent again', async (t) => {
  const { state, prepared, signal } = await setup(t)

  state.leaves = true
  const receipt = await prepared.write(() => true)

  assert.deepEqual(await prepared.verify(receipt, signal), {
    verification: 'unknown',
    evidence: {},
  })
  assert.equal(await prepared.write(() => true), null)
  assert.equal(state.writes, 1)
})

test('a read of the exact bound page is verified, and of another page is not', async (t) => {
  const { state, host, browser, signal, intent } = await setup(t)
  const look = () =>
    host.prepare(
      { ...intent, action: 'get_browser_state' as const },
      signal,
      performance.now() + 1000,
      undefined,
    )
  const same = look()

  assert.ok(same)
  assert.equal(await same.verify(await same.write(() => true), signal), 'verified')
  const other = look()

  state.page = browser.url + 'other'
  assert.ok(other)
  assert.equal(await other.verify(await other.write(() => true), signal), 'unknown')
  assert.equal(state.writes, 0)
})

test('two controls with the same name take no action', async (t) => {
  const { state, prepared, signal } = await setup(t)

  state.copies = 2
  assert.equal(await prepared.verify(await prepared.write(() => true), signal), 'not_dispatched')
  assert.equal(state.writes, 0)
})

test('text goes once into the exact field and is confirmed by the field', async (t) => {
  const { state, prepared, signal } = await setup(t, false, 'hello')

  assert.equal(await prepared.verify(await prepared.write(() => true), signal), 'verified')
  assert.equal(state.writes, 1)
})

test('text the field already had proves nothing about what was typed', async (t) => {
  const { state, prepared, signal } = await setup(t, false, 'hello')

  state.verified = false
  assert.deepEqual(await prepared.verify(await prepared.write(() => true), signal), {
    verification: 'unknown',
    evidence: {},
  })
})

test('a line break at the end sends a one-line field, and what follows is not claimed', async (t) => {
  const { state, prepared, signal } = await setup(t, false, 'hello\n')

  assert.deepEqual(await prepared.verify(await prepared.write(() => true), signal), {
    verification: 'unknown',
    evidence: {},
  })
  assert.equal(state.methods.filter((name) => name === 'Input.dispatchKeyEvent').length, 2)
})

for (const attributes of [
  ['type', 'password'],
  ['type', 'text', 'autocomplete', 'current-password'],
  ['type', 'text', 'autocomplete', 'cc-number'],
  ['type', 'text', 'autocomplete', 'one-time-code'],
  ['disabled', ''],
  ['type', 'file'],
])
  test('nothing is typed into ' + attributes.join(' '), async (t) => {
    const { state, prepared, signal } = await setup(t, false, 'hello')

    state.attributes = attributes
    assert.equal(await prepared.verify(await prepared.write(() => true), signal), 'not_dispatched')
    assert.equal(state.methods.includes('DOM.focus'), false)
    assert.equal(state.writes, 0)
  })

test('a field that lost the focus receives no text', async (t) => {
  const { state, prepared } = await setup(t, false, 'hello')

  state.ready = 'refused'
  assert.equal(await prepared.write(() => true), null)
  assert.equal(state.writes, 0)
})

test('only an initial exact blank tab can navigate to the approved root, then the old binding expires', async (t) => {
  const { state, prepared, signal, host, browser } = await setup(t, true)
  const receipt = await prepared.write(() => true)

  assert.equal(await prepared.verify(receipt, signal), 'verified')
  assert.equal(state.writes, 1)
  assert.equal(await host.refresh(grant, browser, signal), false)
  assert.equal(await host.refresh(grant, { ...browser, url }, signal), true)
})

test('replacement of the blank tab before approval cannot receive navigation', async (t) => {
  const { state, prepared } = await setup(t, true)

  state.tab = 'other'
  assert.equal(await prepared.write(() => true), null)
  assert.equal(state.writes, 0)
})

test('URL or tab divergence after the initial navigation cannot be verified', async (t) => {
  const { state, prepared, signal } = await setup(t, true)
  const receipt = await prepared.write(() => true)

  state.url = url + 'different'
  assert.equal(await prepared.verify(receipt, signal), 'unknown')
})
