import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

const saved: unknown[] = []
const passThrough = ({ children }: { children?: ReactNode }) => createElement('div', null, children)

mock.module('../../components/ui/menu', () => {
  return {
    Menu: passThrough,
    MenuContent: passThrough,
    MenuItem: ({ title, children }: { title?: string; children?: ReactNode }) =>
      createElement('button', { title }, children),
    MenuSubmenu: passThrough,
    MenuSubmenuTrigger: passThrough,
    MenuTrigger: passThrough,
  }
})
mock.module('../../components/agent/panel/SessionSubmenu', () => ({ SessionSubmenu: () => null }))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
const imagePath = '/private/attachments/janela-1.png'

Object.assign(dom, {
  api: {
    attachmentDirectoryPaths: async () => [],
    savePastedAttachments: async (payload: unknown) => {
      saved.push(payload)

      return [imagePath]
    },
    windowCaptureList: async () => ({ ok: true, sources: [] }),
    windowCaptureGetState: async () => ({ enabled: true }),
    windowCaptureSetEnabled: async (enabled: boolean) => ({ enabled }),
  },
})

const { createRoot } = await import('react-dom/client')
const { insertImageRefs, renumberImageRefs } =
  await import('../../components/agent/panel/composerSerialize')
const { removePastedTextChip } = await import('../../components/agent/panel/composerPastedText')
const { insertWindowCapture } = await import('./insertCapture')
const { ComposerAttachmentMenu } = await import('../../components/agent/panel/composerMenus')
const { setWindowCaptureEnabled } = await import('./preference')

function editor() {
  const el = dom.document.createElement('div')

  el.contentEditable = 'true'
  dom.document.body.append(el)

  return el as unknown as HTMLDivElement
}

function setup() {
  const el = editor()
  let paths: string[] = []
  let synced = 0
  const sendCalls = 0
  const addFiles = (next: string[]) => {
    const previous = paths

    paths = Array.from(new Set([...paths, ...next]))
    insertImageRefs(el, previous, next)
  }

  return {
    el,
    paths: () => paths,
    synced: () => synced,
    sendCalls: () => sendCalls,
    addFiles,
    syncEmpty: () => {
      synced += 1
    },
  }
}

test('capture inserts the image attachment and the redacted window text chip without sending', async () => {
  const view = setup()

  saved.length = 0
  await insertWindowCapture(
    {
      bytes: new Uint8Array([1, 2, 3]),
      text: 'hello\nPASSWORD=hunter2\nsk-abcdefghijklmnopqrstuvwx',
      count: 2,
    },
    { editor: view.el, addFiles: view.addFiles, syncEmpty: view.syncEmpty },
  )
  assert.deepEqual(view.paths(), [imagePath])
  assert.match(
    (saved[0] as { files: { name: string; type: string }[] }).files[0]?.name,
    /^janela-\d+\.png$/,
  )
  assert.equal((saved[0] as { files: { type: string }[] }).files[0]?.type, 'image/png')
  assert.ok(view.el.querySelector('[data-image-ref="1"]'))
  const chip = view.el.querySelector<HTMLElement>('[data-pasted-text]')

  assert.ok(chip)
  assert.equal(chip.querySelector('.atlas-mention-label')?.textContent, 'Window text · 2 items')
  assert.match(chip.dataset.pastedText ?? '', /hello/)
  assert.match(chip.dataset.pastedText ?? '', /\[redacted\]/)
  assert.doesNotMatch(chip.dataset.pastedText ?? '', /hunter2|sk-abcdef/)
  assert.equal(view.synced(), 1)
  assert.equal(view.sendCalls(), 0)
  dom.document.body.innerHTML = ''
})

test('removing one of the two chips keeps the other', async () => {
  const view = setup()

  await insertWindowCapture(
    { bytes: new Uint8Array([1, 2, 3]), text: 'Window title', count: 1 },
    { editor: view.el, addFiles: view.addFiles, syncEmpty: view.syncEmpty },
  )
  const chip = view.el.querySelector<HTMLElement>('[data-pasted-text]')

  assert.ok(chip)
  assert.ok(view.el.querySelector('[data-image-ref="1"]'))
  removePastedTextChip(chip)
  assert.equal(view.el.querySelector('[data-pasted-text]'), null)
  assert.ok(view.el.querySelector('[data-image-ref="1"]'))
  assert.deepEqual(view.paths(), [imagePath])

  const second = setup()

  await insertWindowCapture(
    { bytes: new Uint8Array([1, 2, 3]), text: 'Window title', count: 1 },
    { editor: second.el, addFiles: second.addFiles, syncEmpty: second.syncEmpty },
  )
  renumberImageRefs(second.el, 1)
  assert.equal(second.el.querySelector('[data-image-ref]'), null)
  assert.ok(second.el.querySelector('[data-pasted-text]'))
  dom.document.body.innerHTML = ''
})

test('the attachment menu hides Capture window when the switch is off or outside the desktop app', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props = {
    open: true,
    onOpenChange: () => {},
    readOnly: false,
    hero: false,
    localSessionsBySource: {},
    localSessionsLoading: {},
    localSessionsError: {},
    onOpenSource: () => {},
    onAttachSession: () => {},
    onSelectAttachment: () => {},
    onSelectFolderAttachment: () => {},
  }
  const render = () => act(() => root.render(createElement(ComposerAttachmentMenu, props as never)))

  Object.assign(dom, { api: undefined })
  await render()
  assert.equal(container.textContent?.includes('Capture window'), false)

  Object.assign(dom, {
    api: { windowCaptureList: async () => ({ ok: true, sources: [] }) },
  })
  await setWindowCaptureEnabled(true)
  await render()
  assert.ok(container.textContent?.includes('Capture window'))
  await setWindowCaptureEnabled(false)
  await render()
  assert.equal(container.textContent?.includes('Capture window'), false)
  await act(() => root.unmount())
})
