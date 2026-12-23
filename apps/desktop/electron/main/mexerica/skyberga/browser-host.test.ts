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

async function setup(t: TestContext, initial = false) {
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
    verified: true,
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
            if (call.arguments?.pid) {
              assert.equal(call.arguments.pid, 762)
              assert.equal(call.arguments.window_id, 9)

              return result({
                ...binding,
                target_id: state.target,
                mutation_allowed: state.mutation,
                tabs: [{ ...tab, tab_id: state.tab, url: state.url }],
              })
            }

            return result({
              mode: 'snapshot',
              status: 'ok',
              target_id: 'target',
              tab_id: 'tab',
              page: { url },
              snapshot: { complete: true, format: 'semantic_v2' },
              refs: [
                {
                  role: 'button',
                  name: state.label,
                  actions: ['click'],
                  frame: 'main',
                  visibility: 'in_viewport',
                  states: {},
                  ref: 'p2:4',
                },
              ],
            })
          }
          if (!allowed()) return { isError: true, content: [] }
          state.writes++
          if (call.tool === 'browser_navigate') {
            assert.deepEqual(call.arguments, {
              session: 'session',
              tab_id: 'tab',
              target_id: 'target',
              url,
            })
            state.url = url

            return result({ status: 'ok', url })
          }
          assert.equal(call.tool, 'browser_click')
          assert.deepEqual(call.arguments, {
            session: 'session',
            tab_id: 'tab',
            target_id: 'target',
            ref: 'p2:4',
            input_route: 'dom_event',
          })

          return result({ status: 'ok', effect: state.verified ? 'confirmed' : 'unconfirmed' })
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
    semantic: { ...overlay.semantic, role: 'AXButton', redactedLabel: state.label },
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
    initial ? navigate : intent,
    signal,
    performance.now() + 1000,
    control,
  )

  assert.ok(prepared)

  return { state, prepared, signal, host, browser: attached.browser }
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
