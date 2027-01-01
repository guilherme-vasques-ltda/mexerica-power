import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

const { createRoot } = await import('react-dom/client')
const { ImageLightbox } = await import('../../components/agent/panel/ImageLightbox')
const { VisualizePromptContext } =
  await import('../../components/agent/visualize/visualizePromptContext')

const settle = () => new Promise((done) => setTimeout(done))
const file = (id: string, link = id) => ({
  id,
  url: `https://files.example.test/${link}`,
  fileName: `${id}.webm`,
  video: true,
})

async function open(scope: string) {
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const onIndexChange = mock()
  const show = (images = [file('one'), file('two')], index: number | null = 0) =>
    act(async () => {
      root.render(
        createElement(
          VisualizePromptContext.Provider,
          { value: { scope, send: () => {}, insert: () => {} } },
          createElement(ImageLightbox, { images, index, onIndexChange }),
        ),
      )
      await settle()
    })
  const video = () => {
    const element = document.querySelector('video')

    assert.ok(element)

    return element
  }
  /** What the browser reports once the file's header is read. */
  const load = (duration: number) =>
    act(() => {
      Object.defineProperties(video(), {
        readyState: { configurable: true, value: 2 },
        duration: { configurable: true, value: duration },
        videoWidth: { configurable: true, value: 1080 },
        videoHeight: { configurable: true, value: 1920 },
      })
      video().dispatchEvent(new dom.Event('loadedmetadata') as unknown as Event)
    })
  const button = (name: string) => {
    const found = Array.from(document.querySelectorAll('button')).find(
      (element) => element.textContent?.trim() === name,
    )

    assert.ok(found, name)

    return found
  }
  const press = (target: Element, key: string) =>
    act(() => {
      target.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
        }) as unknown as Event,
      )
    })

  await show()

  return { show, video, load, button, press, onIndexChange, close: () => act(() => root.unmount()) }
}

test('a video that never says how long it is still takes a comment', async () => {
  const view = await open('endless')

  try {
    await view.load(Infinity)
    await act(() => view.button('Video review').click())
    assert.equal(view.button('Add comment').disabled, false)
    await act(() => view.button('Add comment').click())
    assert.ok(document.querySelector('textarea'))
  } finally {
    await view.close()
  }
})

test('arrows step from the video to the next file, but not from inside the review', async () => {
  const view = await open('arrows')

  try {
    await view.load(8)
    await act(() => view.button('Video review').click())
    await view.press(view.button('Add comment'), 'ArrowRight')
    assert.equal(view.onIndexChange.mock.calls.length, 0)
    await view.press(view.video(), 'ArrowRight')
    assert.deepEqual(view.onIndexChange.mock.calls, [[1]])
  } finally {
    await view.close()
  }
})

test('a new link, another file and closing the viewer all keep the review of a video', async () => {
  const view = await open('kept')

  try {
    await view.load(8)
    await act(() => view.button('Video review').click())
    await act(() => view.button('Add comment').click())
    const player = view.video()

    await view.show([file('one', 'one?signed=again'), file('two')])
    assert.equal(view.video(), player)
    assert.ok(document.querySelector('textarea'))
    await view.show(undefined, 1)
    assert.equal(document.querySelector('textarea'), null)
    await view.show(undefined, null)
    await view.show(undefined, 0)
    assert.ok(document.querySelector('textarea'))
  } finally {
    await view.close()
  }
})
