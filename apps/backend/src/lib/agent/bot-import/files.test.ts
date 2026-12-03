// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, expect, mock, test } from 'bun:test'

import * as runtimeFile from '@/lib/claude-code-preview/runtime-file'
import { buildDouble, makeInstaller } from '@/lib/test/double-registry'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'

import { importBotFiles } from './files'
import { botBundleSchema } from './manifest'

import type { ImportBatch, ImportItem } from './batch'

const uploadUrl = 'https://storage.test/put'
const downloadUrl = 'https://storage.test/get'

useFileTransferService({
  createTransfer: () => Promise.resolve({ groupId: 'group', files: [{ uploadUrl }] }),
  finalizeTransfer: () => Promise.resolve(),
  resolveDownloads: () => Promise.resolve({ files: [{ downloadUrl }] }),
})

const runtimeSpec = '@/lib/claude-code-preview/runtime-file'
const runtimeDouble = buildDouble(runtimeSpec, runtimeFile)
await mock.module(runtimeSpec, () => runtimeDouble)
const importRuntimeFile = mock(async () => {})
makeInstaller<typeof runtimeFile>(runtimeSpec)({ importRuntimeFile })

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  importRuntimeFile.mockClear()
})

const data = new Uint8Array([1, 2, 3, 4])
const manifest = botBundleSchema.parse({
  format: 'nuphos-bot-bundle',
  version: 1,
  source: { application: 'grok-bot', exportedAt: '2026-11-11T00:00:00Z' },
  bots: [
    {
      key: 'example',
      name: 'Example',
      files: [{ path: 'files/data.bin', destination: 'data.bin' }],
    },
  ],
})

test.each([
  ['a regular file', data],
  [
    'a file represented by a bounded Buffer',
    Buffer.concat([Buffer.alloc(1), data, Buffer.alloc(1)], 6).subarray(1, 5),
  ],
] as const)('imports exactly the selected bytes for %s', async (_name, bytes) => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    expect(input).toBe(uploadUrl)
    expect(init?.method).toBe('PUT')
    const body = init?.body
    expect(body instanceof Blob ? body.size : (body as Uint8Array).byteLength).toBe(data.byteLength)
    expect(new Uint8Array(await new Response(body).arrayBuffer())).toEqual(data)

    return new Response(null, { status: 200 })
  }) as typeof fetch
  const item = { sessionId: 'session' } as ImportItem
  await importBotFiles(
    { userId: 'user', teamId: '000000000000000000000001', runtimeId: 'runtime' } as ImportBatch,
    item,
    manifest.bots[0]!,
    {
      manifest,
      digest: 'fixture',
      files: new Map([['files/data.bin', bytes]]),
      expandedBytes: data.length,
    },
    () => Promise.resolve(),
  )
  expect(importRuntimeFile).toHaveBeenCalledTimes(1)
  expect(importRuntimeFile).toHaveBeenCalledWith(
    expect.objectContaining({ destination: 'data.bin', url: downloadUrl, size: data.length }),
  )
  expect(item.deliveredFiles).toEqual(['files/data.bin'])
})
