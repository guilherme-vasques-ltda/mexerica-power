// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, expect, spyOn, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'

import * as runtimeFile from '@/lib/claude-code-preview/runtime-file'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'

import { readBotBundle } from './archive'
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

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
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
  using importRuntimeFile = spyOn(runtimeFile, 'importRuntimeFile').mockResolvedValue(undefined)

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

test('a stored ZIP entry uploads only its own bytes', async () => {
  const stored = Uint8Array.from({ length: 4096 }, (_, index) => (index * 7) % 251)
  const storedManifest = {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: { application: 'grok-bot', exportedAt: '2026-11-11T00:00:00Z' },
    bots: [
      {
        key: 'research',
        name: 'Research',
        instructions: 'Write cited briefs.',
        files: [{ path: 'files/data.bin', destination: 'data.bin' }],
      },
    ],
  }
  // Level 0 stores the entry, so the reader hands back a view into the whole ZIP.
  const archive = await readBotBundle(
    zipSync(
      { 'manifest.json': strToU8(JSON.stringify(storedManifest)), 'files/data.bin': stored },
      { level: 0 },
    ),
  )
  const uploaded: number[] = []

  // The presigned URL signs the declared size; stop after recording what was sent.
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    uploaded.push((await new Response(init?.body).arrayBuffer()).byteLength)

    return new Response(null, { status: 403 })
  }) as typeof fetch

  await expect(
    importBotFiles(
      { userId: 'user', teamId: '6b10e7127e98aca579aba265', runtimeId: 'runtime' } as ImportBatch,
      { sessionId: 'session' } as ImportItem,
      archive.manifest.bots[0]!,
      archive,
      () => Promise.resolve(),
    ),
  ).rejects.toThrow('Could not stage import file')
  expect(uploaded).toEqual([stored.length])
})

test('records an empty file only after confirmation and skips it on retry', async () => {
  using importRuntimeFile = spyOn(runtimeFile, 'importRuntimeFile')
    .mockRejectedValueOnce(new Error('destination lost the connection'))
    .mockResolvedValue(undefined)

  const batch = {
    userId: 'user',
    teamId: '000000000000000000000001',
    runtimeId: 'runtime',
  } as ImportBatch
  const item = { sessionId: 'session' } as ImportItem
  const archive = {
    manifest,
    digest: 'fixture',
    files: new Map([['files/data.bin', new Uint8Array()]]),
    expandedBytes: 0,
  }
  const saved: (string[] | undefined)[] = []
  const retry = () =>
    importBotFiles(batch, item, manifest.bots[0]!, archive, (next) => {
      saved.push(next.deliveredFiles)

      return Promise.resolve()
    })

  await expect(retry()).rejects.toThrow('destination lost the connection')
  expect(saved).toEqual([undefined])
  await retry()
  await retry()
  expect(importRuntimeFile).toHaveBeenCalledTimes(2)
  expect(importRuntimeFile).toHaveBeenLastCalledWith(
    expect.objectContaining({
      destination: 'data.bin',
      url: undefined,
      size: 0,
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    }),
  )
  expect(saved).toEqual([undefined, undefined, ['files/data.bin']])
})
