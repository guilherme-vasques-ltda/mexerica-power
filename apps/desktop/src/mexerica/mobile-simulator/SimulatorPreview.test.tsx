// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { SimulatorPreview } from './SimulatorPreview.tsx'

import type { MobileSimulatorDevice } from '../../../shared/mexerica/mobile-simulator.ts'

const ANDROID: MobileSimulatorDevice = {
  id: 'android:emulator-5554',
  platform: 'android',
  kind: 'emulator',
  name: 'Pixel 9',
  runtime: null,
  state: 'device',
}

const IPHONE: MobileSimulatorDevice = {
  id: 'ios:11111111-1111-1111-1111-111111111111',
  platform: 'ios',
  kind: 'simulator',
  name: 'iPhone 17 Pro',
  runtime: 'iOS 27.2',
  state: 'booted',
}

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function renderPreview(device: MobileSimulatorDevice) {
  const dom = new Window()
  const calls: { channel: string; input: unknown }[] = []
  const values = {
    window: Object.assign(dom, {
      api: {
        mobileSimulator: async (channel: string, _teamId: string, input: unknown) => {
          calls.push({ channel, input })
          if (channel === 'mobile-simulator:screenshot')
            return { ok: true, value: new Uint8Array([137, 80, 78, 71]) }

          return { ok: true, value: true }
        },
      },
    }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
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
  const inputs: unknown[] = []

  await act(async () => {
    root.render(
      createElement(SimulatorPreview, {
        teamId: 'team-1',
        device,
        enabled: true,
        visible: true,
        onError: () => {},
        onInput: async (input) => {
          inputs.push(input)

          return true
        },
      }),
    )
    await Promise.resolve()
  })
  await flush()
  await flush()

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

  const click = async (label: string) => {
    const button = [...dom.document.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label,
    )

    assert.ok(button, label)
    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    await flush()
  }

  return { dom, body: dom.document.body, calls, inputs, click, unmount }
}

function setBox(image: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width })
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height })
  image.getBoundingClientRect = () =>
    ({ left: 10, top: 20, width: 360, height: 800, right: 370, bottom: 820 }) as DOMRect
}

test('tapping the Android screen maps CSS pixels to portrait and landscape device pixels', async () => {
  const view = await renderPreview(ANDROID)
  const image = view.body.querySelector('img')

  assert.ok(image)
  setBox(image, 1080, 2400)
  await act(async () => {
    image.dispatchEvent(
      new view.dom.MouseEvent('click', { bubbles: true, clientX: 110, clientY: 220 }),
    )
  })
  assert.deepEqual(view.inputs.at(-1), { type: 'tap', x: 300, y: 600 })

  await view.click('Rotate')
  assert.deepEqual(view.inputs.at(-1), { type: 'rotate', rotation: 'landscape' })
  setBox(image, 2400, 1080)
  image.getBoundingClientRect = () =>
    ({ left: 10, top: 20, width: 800, height: 360, right: 810, bottom: 380 }) as DOMRect
  await act(async () => {
    image.dispatchEvent(
      new view.dom.MouseEvent('click', { bubbles: true, clientX: 110, clientY: 220 }),
    )
  })
  assert.deepEqual(view.inputs.at(-1), { type: 'tap', x: 300, y: 600 })
})

test('Android Back, Home, Rotate and text send the right inputs and validate text first', async () => {
  const view = await renderPreview(ANDROID)

  await view.click('Back')
  assert.deepEqual(view.inputs.at(-1), { type: 'key', key: 'back' })
  await view.click('Home')
  assert.deepEqual(view.inputs.at(-1), { type: 'key', key: 'home' })
  await view.click('Rotate')
  assert.deepEqual(view.inputs.at(-1), { type: 'rotate', rotation: 'landscape' })
  await view.click('Rotate')
  assert.deepEqual(view.inputs.at(-1), { type: 'rotate', rotation: 'portrait' })

  const field = view.body.querySelector('input')

  assert.ok(field)
  const setValue = Object.getOwnPropertyDescriptor(
    view.dom.HTMLInputElement.prototype,
    'value',
  )!.set!
  const type = async (value: string) => {
    await act(async () => {
      setValue.call(field, value)
      field.dispatchEvent(new view.dom.Event('input', { bubbles: true }))
    })
  }

  await type('bad; text')
  await view.click('Send')
  assert.match(view.body.textContent ?? '', /Use letters, numbers, spaces and \. , @ _ -/)
  assert.equal(
    view.inputs.some((input) => (input as { type?: string }).type === 'text'),
    false,
  )

  await type('Hello 123')
  await view.click('Send')
  assert.deepEqual(view.inputs.at(-1), { type: 'text', text: 'Hello 123' })
  assert.doesNotMatch(view.body.textContent ?? '', /Use letters, numbers/)
})

test('iPhone hides the Android toolbar and shows the Open in Simulator hint', async () => {
  const view = await renderPreview(IPHONE)
  const text = view.body.textContent ?? ''

  assert.match(text, /To tap and type on the iPhone, use Open in Simulator\./)
  assert.equal(view.body.querySelector('input'), null)
  for (const label of ['Back', 'Home', 'Rotate', 'Send']) {
    assert.equal(
      [...view.body.querySelectorAll('button')].some((item) => item.textContent?.trim() === label),
      false,
      label,
    )
  }
  const status = [...view.body.querySelectorAll('[role="status"]')]

  assert.ok(status.some((item) => item.textContent?.includes('Open in Simulator')))
})
