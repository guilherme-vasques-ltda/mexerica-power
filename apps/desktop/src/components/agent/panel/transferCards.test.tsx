import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { FileTransferGroup } from '../../../types'
import type {
  CopyTransferResult,
  CopyTransferSource,
} from '../../../../shared/mexerica/copy-transfer.ts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const group: FileTransferGroup = {
  groupId: 'group',
  direction: 'download',
  status: 'ready',
  label: null,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  files: [
    {
      id: 'file',
      fileName: 'attachment.txt',
      relPath: 'attachment.txt',
      size: 4,
      contentType: 'text/plain',
      status: 'ready',
      downloadUrl: 'https://storage.invalid/attachment.txt',
    },
  ],
}

mock.module('../../../../electron/agent/channels', () => ({
  resolveChannelAttachment: async () => group,
}))
mock.module('../../../../electron/atlas', () => ({ getFileTransfer: async () => group }))

const { downloadOne } = await import('../../../../electron/fileTransfer/download')
const { api } = await import('../../../api')
const { toastManager } = await import('../../ui/toast')
const { DownloadFilesCard } = await import('./transferCards')
const { createRoot } = await import('react-dom/client')

test('a ready attachment missing from storage shows a download error and saves nothing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'download-missing-'))
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)
  const fetchObject = spyOn(globalThis, 'fetch').mockImplementation(
    async () => new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 }),
  )
  const addToast = spyOn(toastManager, 'add').mockReturnValue('download-error')
  const originalDownload = api.fileTransferDownloadOne
  let pending: Promise<unknown> | undefined

  api.fileTransferDownloadOne = (args) => {
    const path = join(directory, 'attachment.txt')
    const request = downloadOne({ ...args, destPath: path }).then(() => ({ saved: true, path }))

    pending = request

    return request
  }
  dom.document.body.append(box)

  try {
    await act(async () => {
      root.render(<DownloadFilesCard channelId="chat" group={group} teamId="team" />)
    })
    const download = [...box.querySelectorAll('button')].find(
      (button) => button.textContent.trim() === 'Download',
    )

    assert.ok(download)
    await act(async () => {
      download.click()
      assert.ok(pending)
      await assert.rejects(pending, /HTTP 404/)
    })
    assert.equal(fetchObject.mock.calls.length, 1)
    assert.deepEqual(await readdir(directory), [])
    assert.deepEqual(
      addToast.mock.calls.map(([item]) => [item.type, item.title, item.description]),
      [['error', 'Download failed', 'Try again.']],
    )
  } finally {
    await act(async () => root.unmount())
    box.remove()
    api.fileTransferDownloadOne = originalDownload
    addToast.mockRestore()
    fetchObject.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

test('document copy is offered only with the native bridge and confirms after writing', async () => {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)
  const copied = Promise.withResolvers<CopyTransferResult>()
  const copyOne = mock((_source: CopyTransferSource) => copied.promise)
  const addToast = spyOn(toastManager, 'add').mockReturnValue('copy-result')
  const render = async (card: FileTransferGroup, key: string) => {
    await act(async () => {
      root.render(<DownloadFilesCard key={key} channelId="chat" group={card} teamId="team" />)
    })
  }

  dom.document.body.append(box)
  try {
    await render(group, 'older-bridge')
    assert.equal(box.querySelector('[aria-label="Copy file"]'), null)
    assert.ok(box.querySelector('[aria-label="Download"]'))

    Object.defineProperty(dom, 'api', {
      value: { fileTransferCopyOne: copyOne },
      configurable: true,
    })
    await render({ ...group, expiresAt: new Date(0).toISOString() }, 'expired')
    assert.equal(box.querySelector('[aria-label="Copy file"]'), null)
    await render(group, 'available')
    const button = box.querySelector<HTMLButtonElement>('[aria-label="Copy file"]')

    assert.ok(button)
    await act(async () => button.click())
    assert.deepEqual(copyOne.mock.calls, [
      [{ teamId: 'team', channelId: 'chat', groupId: 'group', fileId: 'file' }],
    ])
    assert.equal(box.querySelector('[role="status"]')?.textContent, 'Copying file…')
    assert.equal(addToast.mock.calls.length, 0)
    await act(async () => copied.resolve('copied'))
    assert.deepEqual(
      addToast.mock.calls.map(([item]) => [item.type, item.title]),
      [['success', 'Copied']],
    )
    assert.equal(box.querySelector('[role="status"]')?.textContent, '')
  } finally {
    await act(async () => root.unmount())
    box.remove()
    Reflect.deleteProperty(dom, 'api')
    addToast.mockRestore()
  }
})

test('a copy that kept the clipboard says why', async () => {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)
  const copyOne = mock(async (): Promise<CopyTransferResult> => 'clipboard-changed')
  const addToast = spyOn(toastManager, 'add').mockReturnValue('copy-result')

  dom.document.body.append(box)
  Object.defineProperty(dom, 'api', {
    value: { fileTransferCopyOne: copyOne },
    configurable: true,
  })
  try {
    await act(async () => {
      root.render(<DownloadFilesCard channelId="chat" group={group} teamId="team" />)
    })
    const button = box.querySelector<HTMLButtonElement>('[aria-label="Copy file"]')

    assert.ok(button)
    await act(async () => button.click())
    copyOne.mockResolvedValueOnce('clipboard-unreadable')
    await act(async () => button.click())
    assert.deepEqual(
      addToast.mock.calls.map(([item]) => [item.type, item.title, item.description]),
      [
        [
          'info',
          'Could not copy file',
          'You copied something else while the file was loading, so we kept that. To paste the file, copy it again.',
        ],
        [
          'error',
          'Could not copy file',
          'We could not check what you had already copied, so we kept it. Download the file instead.',
        ],
      ],
    )
  } finally {
    await act(async () => root.unmount())
    box.remove()
    Reflect.deleteProperty(dom, 'api')
    addToast.mockRestore()
  }
})
