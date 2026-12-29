import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotStorageOp, StorageCapabilities } from './contract'
import type { ReactNode } from 'react'

const FILE = {
  id: 'f1',
  folder: 'recebidos',
  name: 'nota.pdf',
  size: 2000,
  contentType: 'application/pdf',
  state: 'ready' as const,
  origin: 'upload',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}
const OLD = {
  ...FILE,
  id: 'f2',
  name: 'velho.zip',
  size: 1000,
  trashedAt: FILE.createdAt,
  purgeAfter: '2026-12-31T10:00:00.000Z',
}

let capabilities: StorageCapabilities = { botStorage: false, shared: false, quota: false }
const calls: BotStorageOp[] = []
const answer = (op: BotStorageOp) => {
  calls.push(op)
  switch (op.kind) {
    case 'list':
      return { files: op.folder === 'recebidos' ? [FILE] : [], folders: [], canWrite: true }
    case 'trashList':
      return { files: [OLD], folders: [], canWrite: true }
    case 'usage':
      return {
        bytes: 3000,
        folders: { recebidos: { bytes: 2000, files: 1 } },
        trash: { bytes: 1000, files: 1 },
      }
    case 'deletions':
      return [
        {
          id: 'd1',
          fileIds: ['f1', 'gone'],
          bytes: 2500,
          reason: 'Espaço de backups antigos',
          createdAt: FILE.createdAt,
          expiresAt: FILE.createdAt,
        },
      ]
    default:
      return null
  }
}

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaStorageCapabilities: async () => capabilities,
    mexericaStorageQuota: async () => null,
    mexericaBotStorage: async (_team: string, _bot: string, op: BotStorageOp) => answer(op),
    mexericaBotStorageDownload: async () => true,
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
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
const { BotFilesSection } = await import('./BotFiles')
const { StorageUsageBar } = await import('./StorageUsageBar')
const { DeletionCard } = await import('./DeletionCard')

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
      calls.length = 0
    },
  }
}

const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as
    HTMLButtonElement | undefined

test('an old server, or one with the storage off, shows nothing and asks for no files', async () => {
  capabilities = { botStorage: false, shared: false, quota: false }
  const view = await render(<BotFilesSection teamId="team" bot="bot" owned />)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
  }
})

test("someone else's Bot shows nothing, even with the storage on", async () => {
  capabilities = { botStorage: true, shared: true, quota: false }
  const view = await render(<BotFilesSection teamId="team" bot="bot" owned={false} />)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
  }
})

test("the owner sees Files, the Bot's request to delete, and can decline it", async () => {
  capabilities = { botStorage: true, shared: false, quota: false }
  const view = await render(<BotFilesSection teamId="team" bot="bot" owned />)

  try {
    const entry = button(view.container, 'Files')

    assert.ok(entry, 'the Files entry is in the Bot panel')
    assert.ok(view.container.textContent?.includes('The Agent asks to delete files for good'))
    await act(async () => entry.click())
    await settle()
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Takes up 3 KB'), 'without a limit only the total shows')
    assert.ok(text.includes('Espaço de backups antigos'))
    assert.ok(text.includes('What will be lost: 2 files, 2.5 KB. This cannot be undone.'))
    assert.ok(
      text.includes('older versions and copies left there stay with whoever owns that bucket'),
    )
    assert.ok(text.includes('nota.pdf · 2 KB'))
    assert.ok(text.includes('and 1 more'))
    assert.equal(view.container.querySelectorAll('[data-testid="file-row"]').length, 1)
    await act(async () => button(view.container, 'Decline')?.click())
    await settle()
    assert.ok(calls.some((op) => op.kind === 'dismissDeletion' && op.requestId === 'd1'))
    assert.ok(!calls.some((op) => op.kind === 'confirmDeletion'))
  } finally {
    await view.unmount()
  }
})

test('the trash offers restore and delete for good, with when it goes away', async () => {
  capabilities = { botStorage: true, shared: false, quota: false }
  const view = await render(<BotFilesSection teamId="team" bot="bot" owned />)

  try {
    await act(async () => button(view.container, 'Files')?.click())
    await settle()
    await act(async () => button(view.container, 'Trash')?.click())
    await settle()
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('velho.zip'))
    assert.ok(text.includes('Deleted for good on'))
    await act(async () => button(view.container, 'Restore')?.click())
    await settle()
    assert.ok(calls.some((op) => op.kind === 'restore' && op.fileId === 'f2'))
    assert.ok(!calls.some((op) => op.kind === 'delete'), 'nothing is deleted without confirming')
  } finally {
    await view.unmount()
  }
})

test('the bar shows percent, used, limit and free, and warns near the limit', async () => {
  const ok = await render(
    <StorageUsageBar
      quota={{ bytes: 380e6, limitBytes: 1e9, freeBytes: 620e6 }}
      usage={undefined}
    />,
  )

  try {
    assert.equal(
      ok.container.querySelector('[data-testid="storage-usage"] p')?.textContent,
      '38% used · 380 MB of 1 GB · 620 MB free',
    )
    assert.equal(ok.container.querySelector('[role="status"]'), null)
  } finally {
    await ok.unmount()
  }
  const near = await render(
    <StorageUsageBar
      quota={{ bytes: 950e6, limitBytes: 1e9, freeBytes: 50e6 }}
      usage={undefined}
    />,
  )

  try {
    assert.ok(near.container.querySelector('[role="status"]')?.textContent?.includes('Almost out'))
  } finally {
    await near.unmount()
  }
})

test('a zero limit shows no space, without a percent or a division by zero', async () => {
  const view = await render(
    <StorageUsageBar quota={{ bytes: 0, limitBytes: 0, freeBytes: 0 }} usage={undefined} />,
  )

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('No space for files on this account'))
    assert.ok(!text.includes('NaN') && !text.includes('%'))
  } finally {
    await view.unmount()
  }
})

test('a request already confirmed only offers to finish deleting, never to decline', async () => {
  const request = {
    id: 'd1',
    fileIds: ['f1'],
    bytes: 2000,
    reason: '',
    createdAt: FILE.createdAt,
    expiresAt: FILE.createdAt,
  }
  const done: string[] = []
  const card = (confirmed: boolean) => (
    <DeletionCard
      request={{ ...request, confirmed }}
      known={[FILE]}
      pending={false}
      onConfirm={() => done.push('confirm')}
      onDecline={() => done.push('decline')}
    />
  )
  const open = await render(card(false))

  try {
    assert.ok(button(open.container, 'Decline'))
    assert.ok(button(open.container, 'Confirm'))
  } finally {
    await open.unmount()
  }
  const resumed = await render(card(true))

  try {
    assert.equal(button(resumed.container, 'Decline'), undefined)
    assert.ok(resumed.container.textContent?.includes('You already confirmed'))
    await act(async () => button(resumed.container, 'Finish deleting')?.click())
    assert.deepEqual(done, ['confirm'])
  } finally {
    await resumed.unmount()
  }
})
