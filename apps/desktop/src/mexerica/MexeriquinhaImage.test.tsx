// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

let reduceMotion = false

mock.module('framer-motion', () => ({ useReducedMotion: () => reduceMotion }))
const { MexeriquinhaImage } = await import('./MexeriquinhaImage')

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

let hidden = false

Object.defineProperty(dom.document, 'hidden', { configurable: true, get: () => hidden })

beforeEach(() => {
  reduceMotion = false
  hidden = false
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
})

type Props = Parameters<typeof MexeriquinhaImage>[0]

async function mount(props: Partial<Props>) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const all: Props = { art: 'developer', state: 'livre', size: 28, ...props }

  await act(() => root.render(createElement(MexeriquinhaImage, all)))
  // The cycle's frames load before the first swap.
  await settle()
  const img = () => {
    const found = container.querySelector('img')

    assert.ok(found, container.innerHTML)

    return found.getAttribute('src') ?? ''
  }

  return {
    img,
    container,
    rerender: (next: Partial<Props>) =>
      act(() => root.render(createElement(MexeriquinhaImage, { ...all, ...next }))),
    unmount: () => act(() => root.unmount()),
  }
}

async function settle() {
  for (let i = 0; i < 5; i++) await act(() => Promise.resolve())
}

async function advance(ms: number) {
  await act(() => {
    jest.advanceTimersByTime(ms)
  })
  await settle()
}

/** Every frame shown while the clock runs `ms`, sampled each 50 ms. */
async function framesOver(view: { img: () => string }, ms: number) {
  const seen = new Set([view.img()])

  for (let at = 0; at < ms; at += 50) {
    await advance(50)
    seen.add(view.img())
  }

  return [...seen].map((src) => /\/([a-z0-9-]+)\.webp$/.exec(src)?.[1])
}

/** When the frame changes while the clock runs `ms`, and to which, to 10 ms. */
async function swapTimes(view: { img: () => string }, ms: number) {
  const swaps: [number, string][] = []

  for (let at = 0, was = view.img(); at < ms; at += 10) {
    await advance(10)
    if (view.img() === was) continue
    was = view.img()
    swaps.push([at, was])
  }

  return swaps
}

test('draws the first frame of its state, from the file sized for its box', async () => {
  const view = await mount({ state: 'livre', size: 28 })

  assert.equal(view.img(), '/mexerica/mexeriquinhas/developer/64/livre-1.webp')
  await view.rerender({ state: 'erro', size: 56 })
  assert.equal(view.img(), '/mexerica/mexeriquinhas/developer/128/erro.webp')
  await view.rerender({ state: 'trabalhando', size: 96, art: 'berga' })
  assert.equal(view.img(), '/mexerica/mexeriquinhas/berga/256/trabalhando-1.webp')
  await view.unmount()
})

test('still, it never changes frame', async () => {
  const view = await mount({ state: 'trabalhando' })

  assert.deepEqual(await framesOver(view, 3000), ['trabalhando-1'])
  await view.unmount()
})

test('animated, it cycles through the frames of its state', async () => {
  const view = await mount({ state: 'trabalhando', animate: true })

  assert.deepEqual((await framesOver(view, 1500)).sort(), ['trabalhando-1', 'trabalhando-2'])
  await view.rerender({ state: 'dormindo' })
  assert.deepEqual((await framesOver(view, 5000)).sort(), ['dormindo-1', 'dormindo-2'])
  await view.rerender({ state: 'livre' })
  assert.deepEqual((await framesOver(view, 10_000)).sort(), ['livre-1', 'piscar'])
  await view.unmount()
})

test('registers the working frames on every loop without changing the avatar scale', async () => {
  for (const [size, source] of [
    [28, 64],
    [38, 128],
    [96, 256],
  ]) {
    const view = await mount({
      art: 'chefe',
      state: 'trabalhando',
      size,
      animate: true,
      style: { width: size, height: size, scale: 1 / 1.18 },
    })
    const img = view.container.querySelector('img')

    assert.ok(img)
    for (let loop = 0; loop < 3; loop++) {
      assert.equal(view.img(), `/mexerica/mexeriquinhas/chefe/${source}/trabalhando-1.webp`)
      assert.equal(img.style.transform, '')
      await advance(450)
      assert.equal(view.img(), `/mexerica/mexeriquinhas/chefe/${source}/trabalhando-2.webp`)
      assert.equal(img.style.transform, 'translateX(4.6875%)')
      assert.equal(img.style.width, `${size}px`)
      assert.equal(img.style.height, `${size}px`)
      assert.equal(img.style.scale, String(1 / 1.18))
      await advance(450)
    }
    assert.match(view.img(), /\/trabalhando-1\.webp$/)
    assert.equal(img.style.transform, '')
    await view.unmount()
  }
})

test('registers a hover blink, then restores the original placement', async () => {
  const view = await mount({ art: 'pesquisa', blinkOnHover: true })
  const img = view.container.querySelector('img')

  assert.ok(img)
  assert.equal(img.style.transform, '')
  await act(() => {
    img.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  await settle()
  assert.match(view.img(), /\/piscar\.webp$/)
  assert.equal(img.style.transform, 'translateX(6.640625%)')
  await advance(160)
  assert.match(view.img(), /\/livre-1\.webp$/)
  assert.equal(img.style.transform, '')
  await view.unmount()
})

test('keeps the anchor when changing between sleeping, waiting, and error poses', async () => {
  const view = await mount({ art: 'chefe', state: 'dormindo', animate: true })
  const img = view.container.querySelector('img')

  assert.ok(img)
  assert.equal(img.style.transform, 'translateX(4.6875%)')
  await advance(1600)
  assert.match(view.img(), /\/dormindo-2\.webp$/)
  assert.equal(img.style.transform, 'translateX(9.765625%)')
  await advance(1600)
  assert.match(view.img(), /\/dormindo-1\.webp$/)
  assert.equal(img.style.transform, 'translateX(4.6875%)')
  await view.rerender({ state: 'precisa-resposta' })
  assert.equal(img.style.transform, 'translateX(9.765625%)')
  await view.rerender({ state: 'erro' })
  assert.equal(img.style.transform, '')
  await view.unmount()
})

test('does not shift Berga or Amazon frames that already share an anchor', async () => {
  for (const art of ['berga', 'amazon']) {
    const view = await mount({ art, state: 'dormindo', animate: true })
    const img = view.container.querySelector('img')

    assert.ok(img)
    assert.equal(img.style.transform, '')
    await advance(1600)
    assert.match(view.img(), /\/dormindo-2\.webp$/)
    assert.equal(img.style.transform, '')
    await view.unmount()
  }
})

test('a state with one frame holds it even when animated', async () => {
  const view = await mount({ state: 'precisa-resposta', animate: true })

  assert.deepEqual(await framesOver(view, 3000), ['precisa-resposta'])
  await view.unmount()
})

test('with reduce motion on, no frame ever changes', async () => {
  reduceMotion = true
  const view = await mount({ state: 'trabalhando', animate: true, blinkOnHover: true })

  assert.deepEqual(await framesOver(view, 3000), ['trabalhando-1'])
  await view.rerender({ state: 'livre' })
  await act(() => {
    view.container
      .querySelector('img')
      ?.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  assert.deepEqual(await framesOver(view, 10_000), ['livre-1'])
  await view.unmount()
})

test('a hidden window stops the cycle, and showing it again resumes', async () => {
  hidden = true
  const view = await mount({ state: 'trabalhando', animate: true })

  assert.deepEqual(await framesOver(view, 3000), ['trabalhando-1'])
  hidden = false
  await act(() => {
    dom.document.dispatchEvent(new dom.Event('visibilitychange'))
  })
  assert.deepEqual((await framesOver(view, 1500)).sort(), ['trabalhando-1', 'trabalhando-2'])
  await view.unmount()
})

test('out of sight it stops, and seen again it is where it would have been', async () => {
  let see: (isIntersecting: boolean) => void = assert.fail

  class Observer {
    constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
      see = (isIntersecting) => report([{ isIntersecting }])
    }
    observe() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: Observer })

  try {
    const view = await mount({ state: 'trabalhando', animate: true })
    const before = await swapTimes(view, 1800)

    await act(() => see(false))
    assert.equal(jest.getTimerCount(), 0)
    assert.equal((await framesOver(view, 9000)).length, 1)

    await act(() => see(true))
    // The same moments of the cycle as before it left: 12 whole cycles have passed.
    assert.deepEqual(await swapTimes(view, 1800), before)
    await view.unmount()
    assert.equal(jest.getTimerCount(), 0)
  } finally {
    Reflect.deleteProperty(globalThis, 'IntersectionObserver')
  }
})

test('pointing at a still free face blinks it once', async () => {
  const view = await mount({ state: 'livre', blinkOnHover: true })
  const img = view.container.querySelector('img')

  assert.ok(img)
  await act(() => {
    img.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  await settle()
  assert.match(view.img(), /\/piscar\.webp$/)
  assert.deepEqual(await framesOver(view, 2000), ['piscar', 'livre-1'])
  assert.match(view.img(), /\/livre-1\.webp$/)
  await view.unmount()
})

test('without blinkOnHover, pointing at it changes nothing', async () => {
  const view = await mount({ state: 'livre' })

  await act(() => {
    view.container
      .querySelector('img')
      ?.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  assert.deepEqual(await framesOver(view, 1000), ['livre-1'])
  await view.unmount()
})

test('pointing at a free face that cycles blinks it at once, and the cycle runs on', async () => {
  const view = await mount({ state: 'livre', animate: true, blinkOnHover: true })
  const img = view.container.querySelector('img')

  assert.ok(img)
  assert.match(view.img(), /\/livre-1\.webp$/)
  await act(() => {
    img.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  await settle()
  assert.match(view.img(), /\/piscar\.webp$/)
  await advance(400)
  assert.match(view.img(), /\/livre-1\.webp$/)
  // The cycle keeps its own pace: its blink still comes, then the face opens again.
  assert.deepEqual((await framesOver(view, 12000)).sort(), ['livre-1', 'piscar'])
  await view.unmount()
})

test('a working face that cycles does not blink when pointed at, nor does reduce motion', async () => {
  const working = await mount({ state: 'trabalhando', animate: true, blinkOnHover: true })

  await act(() => {
    working.container
      .querySelector('img')
      ?.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  await settle()
  assert.doesNotMatch(working.img(), /piscar/)
  await working.unmount()
  reduceMotion = true
  const still = await mount({ state: 'livre', animate: true, blinkOnHover: true })

  await act(() => {
    still.container
      .querySelector('img')
      ?.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
  })
  assert.deepEqual(await framesOver(still, 1000), ['livre-1'])
  await still.unmount()
})
