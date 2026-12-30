import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { StorageCapabilities } from './contract'
import type { StoragePlaceOp } from './places'
import type { ReactNode } from 'react'

const FILE = {
  id: 'b1',
  folder: 'backups',
  name: 'backup.json',
  size: 10,
  contentType: 'application/json',
  state: 'ready' as const,
  origin: 'backup',
  createdAt: '2026-12-06T10:00:00.000Z',
  updatedAt: '2026-12-06T10:00:00.000Z',
}
const MOVE = {
  id: 'm1',
  state: 'copied' as const,
  stoppedByChange: false,
  total: 4,
  copied: 3,
  oldCopies: 3,
  failures: [{ fileId: 'f9', name: 'grande.zip', retrying: false }],
  createdAt: FILE.createdAt,
}
const OFF = new Error(
  `__ATLAS_API_ERROR__${JSON.stringify({ message: 'off', code: 'storage_unavailable' })}`,
)

let capabilities: StorageCapabilities = { botStorage: true, shared: false, quota: false }
let failSave = false
let failConversationCopy = false
const uploads: string[] = []
const places: StoragePlaceOp[] = []
const toasts: string[] = []
const listed: string[] = []
const empty = { files: [], folders: [], canWrite: true }

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaStorageCapabilities: async () => capabilities,
    mexericaStorageQuota: async () => null,
    mexericaBotStorage: async (_t: string, _b: string, op: { kind: string; folder?: string }) => {
      if (op.folder) listed.push(op.folder)

      if (op.kind === 'deletions') return []

      return op.kind === 'list' || op.kind === 'trashList' ? empty : null
    },
    mexericaBotStorageUpload: async (_t: string, _b: string, folder: string) => {
      uploads.push(folder)

      return 'nota-fiscal.pdf'
    },
    mexericaBotStorageDownload: async () => {
      throw OFF
    },
    mexericaStoragePlace: async (_team: string, op: StoragePlaceOp) => {
      places.push(op)
      if (op.kind === 'connectPage')
        return {
          connection: { service: 'r2', label: 'Cloudflare R2', bucket: 'meu-balde', state: 'ok' },
          services: [{ id: 'r2', label: 'Cloudflare R2', testing: false }],
        }
      if (op.kind === 'moves') return [MOVE]
      if (failSave) throw OFF

      if (op.kind === 'exportConversations' && op.conversationId) {
        if (failConversationCopy) throw new Error('offline')

        return {
          file: { ...FILE, folder: 'conversas', name: 'conversas.json' },
          left: 12,
          leftMessages: 12,
        }
      }

      return { file: FILE, left: 2 }
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: string, description?: string) => {
      toasts.push(`info:${title}${title === 'Partial conversation copy' ? description : ''}`)

      return 'test-notice'
    },
    success: (title: string) => toasts.push(`success:${title}`),
    apiError: (title: string) => toasts.push(`error:${title}`),
  },
  toastManager: { close: () => {} },
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ConversationExportMenu } = await import('./ConversationExportMenu')
const { conversationExport } = await import('./conversation-export-preference')
const { BotFilesView } = await import('./BotFiles')
const { downloadBotFile } = await import('./use-bot-files')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(<CurrentUserContext value={viewer}>{node}</CurrentUserContext>))
  await settle()

  return {
    container,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      places.length = 0
      toasts.length = 0
      failSave = false
      failConversationCopy = false
    },
  }
}

const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as
    HTMLButtonElement | undefined

test('a server without move or backup shows neither screen and asks for nothing', async () => {
  capabilities = { botStorage: true, shared: false, quota: false }
  const view = await render(<BotFilesView teamId="team" bot="bot" quota={false} />)

  try {
    assert.equal(view.container.querySelector('[data-testid="storage-place"]'), null)
    assert.equal(view.container.querySelector('[data-testid="save-copies"]'), null)
    assert.deepEqual(places, [])
  } finally {
    await view.unmount()
  }
})

test('with move: where new files go, the progress, failures and the explicit yes', async () => {
  capabilities = { botStorage: true, shared: false, quota: false, move: true }
  const view = await render(<BotFilesView teamId="team" bot="bot" quota={false} />)

  try {
    for (let attempt = 0; attempt < 20 && !button(view.container, 'Delete old copies'); attempt++)
      await settle()
    const place = view.container.querySelector('[data-testid="storage-place"]')
    const text = place?.textContent ?? ''

    assert.ok(text.includes('meu-balde') && text.includes('Cloudflare R2'))
    assert.ok(text.includes('Their old copies are still kept.'))
    assert.ok(text.includes('grande.zip'))
    assert.equal(view.container.querySelector('[data-testid="save-copies"]'), null)
    await act(async () => button(view.container, 'Delete old copies')?.click())
    await settle()
    assert.ok(!places.some((op) => op.kind === 'confirmMove'))
    assert.ok(dom.document.body.textContent?.includes('Delete the old copies?'))
  } finally {
    await view.unmount()
  }
})

test('with backup: the copy is saved, the result shown and its folder opened', async () => {
  capabilities = { botStorage: true, shared: false, quota: false, backup: true }
  const view = await render(<BotFilesView teamId="team" bot="bot" quota={false} />)

  try {
    assert.equal(view.container.querySelector('[data-testid="storage-place"]'), null)
    await act(async () => button(view.container, 'Back up this Agent')?.click())
    await settle()
    assert.deepEqual(places, [{ kind: 'backup', bot: 'bot' }])
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('backup.json'))
    assert.ok(text.includes('Some items did not fit and were left out.'))
    assert.equal(listed.at(-1), 'backups')
  } finally {
    await view.unmount()
  }
})

test('a computer that is off is said plainly, never as a generic error', async () => {
  capabilities = { botStorage: true, shared: false, quota: false, backup: true }
  const view = await render(<BotFilesView teamId="team" bot="bot" quota={false} />)

  try {
    failSave = true
    await act(async () => button(view.container, 'Export conversations')?.click())
    await settle()
    downloadBotFile('team', 'bot', 'f1', 'nota.pdf')
    await settle()
    assert.deepEqual(toasts, [
      'info:This file is on your computer',
      'info:This file is on your computer',
    ])
  } finally {
    await view.unmount()
  }
})

test('Upload file sends into the open folder, says so, and is not offered in the trash', async () => {
  capabilities = { botStorage: true, shared: false, quota: false }
  const view = await render(<BotFilesView teamId="team" bot="bot" quota={false} />)

  try {
    await act(async () => button(view.container, 'Upload file')?.click())
    await settle()
    assert.deepEqual(uploads, ['recebidos'])
    assert.ok(toasts.includes('success:“nota-fiscal.pdf” was uploaded'))
    await act(async () => button(view.container, 'Trash')?.click())
    await settle()
    assert.equal(button(view.container, 'Upload file'), undefined)
  } finally {
    await view.unmount()
  }
})

async function clickCopyAction() {
  const trigger = dom.document.querySelector<HTMLElement>('button[aria-label="More actions"]')

  assert.ok(trigger)
  await act(async () => trigger.click())
  await settle()
  const option = [...dom.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (node) => node.textContent === 'Export this conversation',
  )

  assert.ok(option)
  await act(async () => option.click())
  await settle()
}

test('the open conversation is exported only after confirming the scope and destination', async () => {
  capabilities = { botStorage: true, shared: false, quota: false, backup: true }
  const view = await render(<ConversationExportMenu teamId="team" bot="bot" conversationId="c7" />)

  try {
    await clickCopyAction()
    assert.match(dom.document.body.textContent ?? '', /Files \/ Conversations/u)
    assert.deepEqual(places, [])
    const cancel = button(dom.document.body, 'Cancel')

    assert.ok(cancel)
    await act(async () => cancel.click())
    await settle()
    assert.deepEqual(places, [])

    await clickCopyAction()
    const submit = button(dom.document.body, 'Export')

    assert.ok(submit)
    await act(async () => submit.click())
    await settle()
    assert.deepEqual(places, [{ kind: 'exportConversations', bot: 'bot', conversationId: 'c7' }])
    assert.match(toasts.at(-1) ?? '', /Partial conversation copy.+Messages left out \(12\)/u)
  } finally {
    await view.unmount()
  }
})

test('the conversation export honors the device switch and the server capability', async () => {
  for (const backup of [undefined, true] as const) {
    capabilities = { botStorage: true, shared: false, quota: false, backup }
    conversationExport.set(!backup)
    const view = await render(
      <ConversationExportMenu teamId="team" bot="bot" conversationId="c7" />,
    )

    try {
      assert.equal(view.container.querySelector('button[aria-label="More actions"]'), null)
    } finally {
      await view.unmount()
      conversationExport.set(true)
    }
  }
})

test('the conversation export reports failure without claiming that the file was saved', async () => {
  capabilities = { botStorage: true, shared: false, quota: false, backup: true }
  failConversationCopy = true
  const view = await render(<ConversationExportMenu teamId="team" bot="bot" conversationId="c7" />)

  try {
    await clickCopyAction()
    const submit = button(dom.document.body, 'Export')

    assert.ok(submit)
    await act(async () => submit.click())
    await settle()
    assert.deepEqual(toasts, ['info:Saving the copy…', 'error:Could not save the copy'])
  } finally {
    await view.unmount()
  }
})
