import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  CustomEvent: dom.CustomEvent,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: () => ({
    phase: { kind: 'idle' },
    start: () => undefined,
    stop: () => undefined,
    cancel: () => undefined,
  }),
}))
const { createRoot } = await import('react-dom/client')
const { createSkybergaPreloadApi } = await import('../../../electron/preload-parts/skyberga.ts')
const { SETTINGS_IPC } = await import('../../../electron/main/mexerica/skyberga/settings-wire.ts')
const { AVAILABILITY_IPC } = await import('../../../electron/main/mexerica/skyberga/host-wire.ts')
const { SKYBERGA_IPC } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { skybergaFixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { DEFAULT_SETTINGS } = await import('./memory-settings.ts')
const { ConversationControl } = await import('./ConversationControl')
const { openHere } = await import('./opener.ts')

let state: string
let bridgeUp: boolean
let grants: { screen: boolean; accessibility: boolean }
let runtime: (() => void) | undefined
const starts: unknown[] = []
const sent: string[] = []
const app: string[] = []
const roots: ReturnType<typeof createRoot>[] = []

beforeEach(() => {
  state = 'ready'
  bridgeUp = true
  grants = { screen: true, accessibility: true }
  runtime = undefined
  for (const list of [starts, sent, app]) list.length = 0
  Object.assign(dom, {
    mexericaSkyberga: createSkybergaPreloadApi(
      {
        invoke: async (channel: string, command: unknown) => {
          if (!bridgeUp) throw new Error('No handler registered')
          if (channel === SETTINGS_IPC.load) return { ...DEFAULT_SETTINGS, enabled: true }
          if (channel === AVAILABILITY_IPC) return state
          if (channel !== SKYBERGA_IPC.command) return null
          starts.push(command)
          if (state === 'ready') return { ok: true, snapshot: skybergaFixtures.idle }

          return { ok: false, error: state === 'busy' ? 'busy_session' : 'policy_denied' }
        },
        on: () => undefined,
        removeListener: () => undefined,
      },
      true,
    ),
    api: {
      onLocalRuntimeState: (listener: () => void) => {
        runtime = listener

        return () => {
          runtime = undefined
        }
      },
      mexericaConnectComputer: async () => {
        app.push('reconnect')
        state = 'ready'
      },
      appMacPermissions: async () => grants,
      appRelaunch: async () => {
        app.push('restart')
      },
    },
  })
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

async function open() {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)

  roots.push(root)
  await act(async () =>
    root.render(
      createElement(ConversationControl, {
        conversationId: 'chat',
        teamId: 'team',
        send: (text: string) => Boolean(sent.push(text)),
      }),
    ),
  )
  const press = () => act(async () => el.querySelector('button')?.click())

  assert.equal(el.innerHTML, '', 'the conversation has no button of its own')
  await act(async () => openHere()?.())

  return {
    press,
    notice: () => el.querySelector('[role="alert"]')?.textContent ?? null,
    button: () => el.querySelector('button')?.textContent,
  }
}

test('each cause has its own text and its own step', async () => {
  const texts = new Set<string | null>()

  for (const [cause, step] of [
    ['offline', 'Reconnect'],
    ['busy', 'Try again'],
    ['not_seen', 'Try again'],
    ['unreachable', 'Try again'],
    ['failed', 'Try again'],
    ['off', 'Open Settings'],
    ['not_offered', 'Close'],
  ] as const) {
    state = cause
    const view = await open()

    texts.add(view.notice())
    assert.equal(view.button(), step, cause)
  }
  bridgeUp = false
  const view = await open()

  texts.add(view.notice())
  assert.equal(view.button(), 'Restart Mexerica')
  assert.equal(texts.size, 8)
  assert.equal(texts.has(null), false)
  await view.press()
  assert.deepEqual(app, ['restart'])
})

test('the network drops and comes back: the notice clears itself and nothing is sent', async () => {
  for (const back of [
    () => dom.dispatchEvent(new dom.Event('online')),
    () => dom.dispatchEvent(new dom.Event('focus')),
    () => runtime?.(),
  ]) {
    state = 'unreachable'
    starts.length = 0
    const view = await open()

    assert.match(view.notice() ?? '', /did not answer/)
    await act(async () => void back())
    assert.match(view.notice() ?? '', /did not answer/, 'still down, still said')
    state = 'offline'
    await act(async () => void back())
    assert.match(view.notice() ?? '', /not connected/, 'the notice follows the cause')
    state = 'ready'
    await act(async () => void back())
    assert.equal(view.notice(), null)
    assert.equal(view.button(), undefined)
    assert.equal(runtime, undefined, 'nothing keeps checking once it is clear')
    assert.equal(starts.length, 1, 'only the click opened')
    assert.deepEqual(sent, [])
  }
})

test('Reconnect, Try again and Close do what they say', async () => {
  state = 'offline'
  const offline = await open()

  await offline.press()
  assert.deepEqual(app, ['reconnect'])
  assert.equal(offline.notice(), null)
  assert.equal(starts.length, 1)

  state = 'busy'
  const busy = await open()

  state = 'ready'
  await busy.press()
  assert.equal(busy.notice(), null)
  assert.equal(starts.length, 3)

  state = 'not_offered'
  const gone = await open()

  await gone.press()
  assert.equal(gone.notice(), null)
  assert.equal(starts.length, 4)
  assert.deepEqual(sent, [])
})

test('the first time it opens without what macOS has to allow, it says which one', async () => {
  const dialog = () => dom.document.querySelector('[role="alertdialog"]')?.textContent ?? null

  await open()
  assert.equal(dialog(), null)
  grants = { screen: true, accessibility: false }
  await open()
  assert.equal(starts.length, 2)
  assert.match(dialog() ?? '', /Mexerica needs Accessibility/)
})

test('only the conversation on the screen can be opened from the icon', async () => {
  await open()
  assert.ok(openHere())
  await act(() => roots.splice(0).forEach((root) => root.unmount()))
  assert.equal(openHere(), null)
})
