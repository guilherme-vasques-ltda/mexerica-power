// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { toast } from '../../components/ui/toast.ts'

import { errorText } from './errorText.ts'
import { MobileSimulatorPanel } from './MobileSimulatorPanel.tsx'

type Call = { channel: string; teamId: string; input: unknown }
type Reply = (channel: string, teamId: string, input: unknown) => Promise<unknown>

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function renderPanel(
  reply: Reply,
  options: { visible?: boolean } = {},
): Promise<{
  body: Document['body']
  calls: Call[]
  click: (label: string) => Promise<void>
  unmount: () => Promise<void>
  render: (visible?: boolean) => Promise<void>
}> {
  const dom = new Window()
  const calls: Call[] = []
  const api = {
    mobileSimulator: async (channel: string, teamId: string, input: unknown) => {
      calls.push({ channel, teamId, input })

      return reply(channel, teamId, input)
    },
  }
  const values = {
    window: Object.assign(dom, { api }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    PointerEvent: dom.PointerEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    Blob,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.resolve()
    })
  }
  const render = async (visible = true) => {
    await act(async () => {
      root.render(
        createElement(MobileSimulatorPanel, { teamId: 'team-1', ownerId: 'tab-1', visible }),
      )
      await Promise.resolve()
    })
    await flush()
  }

  await render(options.visible ?? true)

  const unmount = async () => {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }

  cleanup = unmount

  return {
    body: dom.document.body,
    calls,
    render,
    unmount,
    click: async (label) => {
      const button = [...dom.document.querySelectorAll('button')].find(
        (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
      )

      assert.ok(button, label)
      await act(async () => {
        button.click()
        await Promise.resolve()
      })
      await flush()
    },
  }
}

test('both tools missing shows the empty state with the reasons and Try again', async () => {
  const panel = await renderPanel(async (channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return { ok: true, value: { ios: 'unsupported-platform', android: 'sdk-missing' } }
    if (channel === 'mobile-simulator:list') return { ok: true, value: [] }

    return { ok: true, value: true }
  })

  assert.ok(panel.body.querySelector('svg.lucide-smartphone'))
  assert.match(panel.body.textContent ?? '', /See your iPhone or Android app next to the chat/)
  assert.match(panel.body.textContent ?? '', /iPhone simulators need a Mac with Xcode\./)
  assert.match(panel.body.textContent ?? '', /Install Android Studio to use the Android emulator\./)
  assert.equal(panel.body.querySelectorAll('[role="status"]').length, 2)
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Try again'))
})

test('iOS unsupported with an On Android device shows its line, picker and screenshot', async () => {
  const panel = await renderPanel((channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return Promise.resolve({ ok: true, value: { ios: 'unsupported-platform', android: 'ready' } })
    if (channel === 'mobile-simulator:list')
      return Promise.resolve({
        ok: true,
        value: [
          {
            id: 'android:emulator-5554',
            platform: 'android',
            kind: 'emulator',
            name: 'Pixel 8',
            runtime: null,
            state: 'device',
          },
        ],
      })
    if (channel === 'mobile-simulator:screenshot')
      return Promise.resolve({ ok: true, value: new Uint8Array([137, 80, 78, 71]) })

    return Promise.resolve({ ok: true, value: true })
  })

  assert.match(panel.body.textContent ?? '', /iPhone simulators need a Mac with Xcode\./)
  assert.doesNotMatch(panel.body.textContent ?? '', /Install Android Studio/)
  assert.match(panel.body.textContent ?? '', /Pixel 8 · On/)
  const image = panel.body.querySelector('img')

  assert.ok(image)
  assert.equal(image.getAttribute('alt'), 'Screen of Pixel 8')
  assert.ok(image.getAttribute('src')?.startsWith('blob:'))
  assert.ok(![...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Refresh'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Light'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Dark'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Back'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Home'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Rotate'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Send'))
  assert.doesNotMatch(
    panel.body.textContent ?? '',
    /To tap and type on the iPhone, use Open in Simulator\./,
  )
})

test('an iPhone on keeps Open in Simulator and Light/Dark, hides Android controls and shows its hint', async () => {
  const panel = await renderPanel((channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return Promise.resolve({ ok: true, value: { ios: 'ready', android: 'ready' } })
    if (channel === 'mobile-simulator:list')
      return Promise.resolve({
        ok: true,
        value: [
          {
            id: 'ios:11111111-1111-1111-1111-111111111111',
            platform: 'ios',
            kind: 'simulator',
            name: 'iPhone 17 Pro',
            runtime: 'iOS 27.2',
            state: 'booted',
          },
        ],
      })
    if (channel === 'mobile-simulator:screenshot')
      return Promise.resolve({ ok: true, value: new Uint8Array([137, 80, 78, 71]) })

    return Promise.resolve({ ok: true, value: true })
  })

  const text = panel.body.textContent ?? ''

  assert.match(text, /iPhone 17 Pro · On/)
  assert.ok(
    [...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Open in Simulator'),
  )
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Light'))
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Dark'))
  assert.match(text, /To tap and type on the iPhone, use Open in Simulator\./)
  for (const label of ['Back', 'Home', 'Rotate', 'Send']) {
    assert.ok(![...panel.body.querySelectorAll('button')].some((b) => b.textContent === label))
  }
  assert.equal(panel.body.querySelector('input[aria-label="Type text"]'), null)
})

test('no devices shows the one-line empty message and Try again', async () => {
  const panel = await renderPanel(async (channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return { ok: true, value: { ios: 'ready', android: 'ready' } }
    if (channel === 'mobile-simulator:list') return { ok: true, value: [] }

    return { ok: true, value: true }
  })

  assert.match(
    panel.body.textContent ?? '',
    /No simulator found\. Create one in Xcode or Android Studio\./,
  )
  assert.ok([...panel.body.querySelectorAll('button')].some((b) => b.textContent === 'Try again'))
})

test('an error code becomes a hand-written toast sentence', async () => {
  const error = spyOn(toast, 'error').mockImplementation(() => {})
  const panel = await renderPanel((channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return Promise.resolve({ ok: true, value: { ios: 'ready', android: 'ready' } })
    if (channel === 'mobile-simulator:list')
      return Promise.resolve({
        ok: true,
        value: [
          {
            id: 'ios:11111111-1111-1111-1111-111111111111',
            platform: 'ios',
            kind: 'simulator',
            name: 'iPhone 16',
            runtime: 'iOS 18.1',
            state: 'shutdown',
          },
        ],
      })
    if (channel === 'mobile-simulator:boot') return Promise.resolve({ ok: false, error: 'timeout' })

    return Promise.resolve({ ok: true, value: true })
  })

  await panel.click('Turn on')
  assert.equal(error.mock.calls.length, 1)
  assert.deepEqual(error.mock.calls[0], [
    'Mobile simulator',
    'The simulator took too long to answer. Try again.',
  ])
  error.mockRestore()
  assert.equal(errorText('failed'), 'Could not finish this action on the simulator. Try again.')
  assert.equal(errorText('invalid-input'), errorText('failed'))
  assert.equal(
    errorText('device-not-found'),
    'This device is no longer available. Pick another one.',
  )
  assert.equal(errorText('unsupported'), 'This action is not available on this device.')
})

test('unmount releases the simulator with the tab as owner', async () => {
  const panel = await renderPanel(async (channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return { ok: true, value: { ios: 'ready', android: 'ready' } }
    if (channel === 'mobile-simulator:list') return { ok: true, value: [] }

    return { ok: true, value: true }
  })

  assert.ok(!panel.calls.some((call) => call.channel === 'mobile-simulator:release'))
  await panel.unmount()
  cleanup = undefined
  const release = panel.calls.find((call) => call.channel === 'mobile-simulator:release')

  assert.ok(release)
  assert.equal(release.teamId, 'team-1')
  assert.deepEqual(release.input, { ownerId: 'tab-1' })
})
