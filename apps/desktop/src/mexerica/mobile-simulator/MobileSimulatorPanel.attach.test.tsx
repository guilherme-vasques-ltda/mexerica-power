// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
  KeyboardEvent: dom.KeyboardEvent,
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
  File,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../image-annotation/flattenAnnotation.ts', () => ({
  MAX_UPLOAD_IMAGE_BYTES: 100 * 1024 * 1024,
  AnnotationSizeLimitError: class AnnotationSizeLimitError extends Error {},
  flattenAnnotatedImage: async ({ fileName }: { fileName: string }) =>
    new File([new Uint8Array([1, 2, 3])], fileName, { type: 'image/png' }),
}))

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast.ts')
const { MobileSimulatorPanel } = await import('./MobileSimulatorPanel.tsx')
const { claimComposerDrafts, composerDraftKey, loadComposerDraft } =
  await import('../../components/agent/panel/composerDrafts.ts')

type Reply = (channel: string, teamId: string, input: unknown) => Promise<unknown>

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
  dom.document.body.innerHTML = ''
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })

  return { promise, resolve }
}

function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(24)

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const view = new DataView(bytes.buffer)

  view.setUint32(16, width)
  view.setUint32(20, height)

  return bytes
}

const ANDROID_DEVICE = {
  id: 'android:emulator-5554',
  platform: 'android',
  kind: 'emulator',
  name: 'Pixel 9',
  runtime: null,
  state: 'device',
}

async function renderPanel(reply: Reply, options: { sessionId?: string | null } = {}) {
  dom.localStorage.clear()
  claimComposerDrafts('user-1')
  const calls: { channel: string; input: unknown }[] = []
  const saved: unknown[] = []
  const api = {
    mobileSimulator: async (channel: string, teamId: string, input: unknown) => {
      calls.push({ channel, input })

      return reply(channel, teamId, input)
    },
    savePastedAttachments: async (payload: unknown) => {
      saved.push(payload)

      return ['/pasted/annotated-screen.png']
    },
    readImageAttachment: async () => ({ url: 'data:image/png;base64,AA==' }),
  }

  Object.assign(dom, { api })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.resolve()
    })
  }
  const sessionId = options.sessionId === undefined ? 'session-a' : options.sessionId

  await act(async () => {
    root.render(
      createElement(MobileSimulatorPanel, {
        teamId: 'team-1',
        ownerId: 'tab-1',
        sessionId,
        visible: true,
      }),
    )
    await Promise.resolve()
  })
  await flush()

  const unmount = async () => {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
  }

  cleanup = unmount

  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
    ) as HTMLButtonElement | undefined
  const click = async (label: string) => {
    const target = button(label)

    assert.ok(target, label)
    await act(async () => {
      target.click()
      await Promise.resolve()
    })
    await flush()
  }

  return {
    body: dom.document.body,
    calls,
    saved,
    button,
    click,
    flush,
    unmount,
  }
}

function replyFor(screenshot: () => Promise<unknown>): Reply {
  return async (channel) => {
    if (channel === 'mobile-simulator:diagnose')
      return { ok: true, value: { ios: 'ready', android: 'ready' } }
    if (channel === 'mobile-simulator:list') return { ok: true, value: [ANDROID_DEVICE] }
    if (channel === 'mobile-simulator:screenshot') return screenshot()

    return { ok: true, value: true }
  }
}

test('Attach to chat is hidden without a conversation and disabled before a frame arrives', async () => {
  const noSession = await renderPanel(
    replyFor(async () => ({ ok: true, value: png(120, 240) })),
    { sessionId: null },
  )

  assert.equal(noSession.button('Attach to chat'), undefined)
  await noSession.unmount()
  cleanup = undefined
  dom.document.body.innerHTML = ''

  const pending = deferred<unknown>()
  const panel = await renderPanel(replyFor(() => pending.promise))
  const attach = panel.button('Attach to chat')

  assert.ok(attach)
  assert.equal(attach.disabled, true, 'no live frame yet')
  pending.resolve({ ok: true, value: png(120, 240) })
  await panel.flush()
  assert.equal(panel.button('Attach to chat')?.disabled, false)
})

test('save adds the annotated frame to the conversation draft and announces it off screen', async () => {
  const success = spyOn(toast, 'success').mockImplementation(() => {})
  const panel = await renderPanel(replyFor(async () => ({ ok: true, value: png(120, 240) })))

  await panel.flush()
  assert.equal(panel.button('Attach to chat')?.disabled, false)
  await panel.click('Attach to chat')

  const dialog = panel.body.querySelector('[role="dialog"]')

  assert.ok(dialog)
  const image = dialog.querySelector('img')

  assert.ok(image)
  assert.match(image.getAttribute('alt') ?? '', /^simulator-Pixel-9-\d{4}\.png$/)
  assert.ok(dialog.querySelector('[role="toolbar"][aria-label="Annotation tools"]'))

  await panel.click('Draw arrow (A)')
  const svg = dialog.querySelector('svg') as unknown as SVGSVGElement

  assert.ok(svg)
  svg.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 120,
      bottom: 240,
      width: 120,
      height: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  await act(async () => {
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

    fire('pointerdown', 10, 10)
    fire('pointermove', 80, 120)
    fire('pointerup', 80, 120)
  })
  await panel.click('Done')

  assert.equal(panel.saved.length, 1)
  const payload = panel.saved[0] as { files: { name: string; type: string }[] }

  assert.match(payload.files[0]?.name ?? '', /^simulator-Pixel-9-\d{4}\.png$/)
  assert.equal(payload.files[0]?.type, 'image/png')
  assert.deepEqual(loadComposerDraft(composerDraftKey('team-1', 'session-a'))?.filePaths, [
    '/pasted/annotated-screen.png',
  ])
  assert.equal(loadComposerDraft(composerDraftKey('team-1', 'session-b')), null)
  assert.equal(success.mock.calls.length, 1)
  assert.deepEqual(success.mock.calls[0], ['Screen added to the chat'])
  assert.equal(panel.body.querySelector('[role="dialog"]'), null)
  success.mockRestore()
})

test('cancel closes the annotation without saving or touching the draft', async () => {
  const success = spyOn(toast, 'success').mockImplementation(() => {})
  const panel = await renderPanel(replyFor(async () => ({ ok: true, value: png(120, 240) })))

  await panel.flush()
  await panel.click('Attach to chat')
  assert.ok(panel.body.querySelector('[role="toolbar"][aria-label="Annotation tools"]'))
  await panel.click('Cancel')

  assert.equal(panel.saved.length, 0)
  assert.equal(loadComposerDraft(composerDraftKey('team-1', 'session-a')), null)
  assert.equal(success.mock.calls.length, 0)
  assert.equal(panel.body.querySelector('[role="dialog"]'), null)
  success.mockRestore()
})
