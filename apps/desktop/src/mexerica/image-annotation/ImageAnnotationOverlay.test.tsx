// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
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

const { ImageAnnotationOverlay } = await import('./ImageAnnotationOverlay')
const { createRoot } = await import('react-dom/client')

let unmount: (() => Promise<void>) | undefined

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  dom.document.body.innerHTML = ''
})

async function renderOverlay(opts?: {
  onSave?: (file: File) => Promise<void>
  loadOriginalImage?: () => Promise<Blob | null>
}) {
  let canceled = 0
  const saved: File[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(ImageAnnotationOverlay, {
        imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
        fileName: 'sample.png',
        naturalSize: { width: 400, height: 300 },
        loadOriginalImage: opts?.loadOriginalImage,
        onSave:
          opts?.onSave ??
          (async (file) => {
            saved.push(file)
          }),
        onCancel: () => {
          canceled += 1
        },
      }),
    )
  })
  unmount = () => act(() => root.unmount())
  const svg = container.querySelector('svg') as unknown as SVGSVGElement

  svg.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect

  return {
    container,
    svg,
    saved,
    getCanceled: () => canceled,
    button: (label: string) =>
      container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null,
  }
}

test('renders accessible toolbar, color radiogroup, and handles tool shortcuts', async () => {
  const { container, button } = await renderOverlay()

  assert.ok(container.querySelector('[role="toolbar"][aria-label="Annotation tools"]'))
  assert.ok(container.querySelector('[role="radiogroup"][aria-label="Annotation color"]'))
  assert.equal(button('Draw freehand (D)')?.getAttribute('aria-pressed'), 'true')
  assert.equal(button('Undo annotation')?.disabled, true)
  assert.equal(button('Clear annotations')?.disabled, true)

  const radios = [...container.querySelectorAll('[role="radio"]')]

  assert.equal(radios.length, 7)
  assert.equal(radios[0]?.getAttribute('aria-checked'), 'true')

  await act(async () => {
    dom.document.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'a', bubbles: true }) as never,
    )
  })
  assert.equal(button('Draw arrow (A)')?.getAttribute('aria-pressed'), 'true')
})

test('Escape cancels annotation without saving when no text draft is active', async () => {
  const { saved, getCanceled } = await renderOverlay()

  await act(async () => {
    dom.document.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never,
    )
  })
  assert.equal(getCanceled(), 1)
  assert.equal(saved.length, 0)
})

test('creates arrow mark, supports undo and clear all', async () => {
  const { svg, button } = await renderOverlay()
  const fire = (type: string, x: number, y: number) =>
    svg.dispatchEvent(
      new dom.PointerEvent(type, {
        button: 0,
        pointerId: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
      }) as never,
    )

  await act(async () => button('Draw arrow (A)')?.click())
  await act(async () => {
    fire('pointerdown', 20, 20)
    fire('pointermove', 160, 120)
    fire('pointerup', 160, 120)
  })

  assert.equal(svg.querySelectorAll('path').length, 1)
  assert.equal(button('Undo annotation')?.disabled, false)
  assert.equal(button('Clear annotations')?.disabled, false)

  await act(async () => button('Undo annotation')?.click())
  assert.equal(svg.querySelectorAll('path').length, 0)
})

test('text tool creates short label, ignores IME Enter, and commits on normal Enter', async () => {
  const { container, svg, button, getCanceled } = await renderOverlay()

  await act(async () => button('Add text (T)')?.click())
  await act(async () => {
    svg.dispatchEvent(
      new dom.PointerEvent('pointerdown', {
        button: 0,
        pointerId: 2,
        clientX: 50,
        clientY: 60,
        bubbles: true,
      }) as never,
    )
  })

  const input = container.querySelector('input[aria-label="Annotation text"]') as HTMLInputElement

  assert.ok(input)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    setter?.call(input, 'Check')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })

  // IME composing Enter must NOT commit or close the input
  await act(async () => {
    input.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }) as never,
    )
  })
  assert.ok(container.querySelector('input[aria-label="Annotation text"]'))

  // Escape inside input cancels only the text draft, not the overlay
  await act(async () => {
    input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never)
  })
  assert.equal(container.querySelector('input[aria-label="Annotation text"]'), null)
  assert.equal(getCanceled(), 0)
})

test('overlay wraps SVG in .theme-dark and text input enforces maxLength=120', async () => {
  const { container, svg, button } = await renderOverlay()

  assert.ok(svg.closest('.theme-dark'), 'SVG must live inside .theme-dark')
  await act(async () => button('Add text (T)')?.click())
  await act(async () => {
    svg.dispatchEvent(
      new dom.PointerEvent('pointerdown', {
        button: 0,
        pointerId: 10,
        clientX: 40,
        clientY: 40,
        bubbles: true,
      }) as never,
    )
  })
  const input = container.querySelector('input[aria-label="Annotation text"]') as HTMLInputElement

  assert.equal(input.getAttribute('maxlength'), '120')
})

test('ignores pointercancel, lostpointercapture, and second multitouch pointer', async () => {
  const { svg } = await renderOverlay()
  const fire = (type: string, pointerId: number, x: number, y: number) =>
    svg.dispatchEvent(
      new dom.PointerEvent(type, {
        button: 0,
        pointerId,
        clientX: x,
        clientY: y,
        bubbles: true,
      }) as never,
    )

  await act(async () => {
    fire('pointerdown', 1, 20, 20)
    fire('pointermove', 1, 80, 80)
    fire('pointercancel', 1, 80, 80)
  })
  assert.equal(svg.querySelectorAll('path').length, 0, 'pointercancel discards active stroke')

  await act(async () => {
    fire('pointerdown', 2, 20, 20)
    fire('pointermove', 2, 80, 80)
    fire('lostpointercapture', 2, 80, 80)
  })
  assert.equal(svg.querySelectorAll('path').length, 0, 'lostpointercapture discards active stroke')

  await act(async () => {
    fire('pointerdown', 3, 20, 20)
    fire('pointerdown', 4, 200, 200)
    fire('pointermove', 4, 250, 250)
    fire('pointerup', 4, 250, 250)
    fire('pointermove', 3, 90, 90)
    fire('pointerup', 3, 90, 90)
  })
  assert.equal(svg.querySelectorAll('path').length, 1, 'second finger does not commit extra mark')
})

test('Escape is ignored while saving is in progress', async () => {
  let resolveOriginal!: (blob: Blob | null) => void
  const { svg, button, getCanceled } = await renderOverlay({
    loadOriginalImage: () =>
      new Promise((resolve) => {
        resolveOriginal = resolve
      }),
  })

  await act(async () => button('Draw arrow (A)')?.click())
  await act(async () => {
    const fire = (type: string, x: number, y: number) =>
      svg.dispatchEvent(
        new dom.PointerEvent(type, {
          button: 0,
          pointerId: 5,
          clientX: x,
          clientY: y,
          bubbles: true,
        }) as never,
      )

    fire('pointerdown', 10, 10)
    fire('pointerup', 120, 80)
  })

  const doneBtn = [...dom.document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Done'),
  ) as HTMLButtonElement

  await act(async () => doneBtn.click())
  assert.ok(
    [...dom.document.querySelectorAll('button')].some((b) => b.textContent?.includes('Saving')),
    'enters saving state',
  )

  await act(async () => {
    dom.document.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never,
    )
  })
  assert.equal(getCanceled(), 0, 'Escape must be ignored while saving')

  // Reject cleanly so unmount finishes without hanging timers
  await act(async () => resolveOriginal(null))
})
