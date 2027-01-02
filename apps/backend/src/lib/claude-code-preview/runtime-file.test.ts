// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import * as transfers from '@/lib/file-transfer/service'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useLocalRuntimePresence } from '@/lib/test/doubles/local-runtime-presence'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { parseConversationFileManifest } from '@/mexerica/conversation-move/files-manifest'

import { controlRegistry } from './agent-chat-registry'
import {
  conversationFileManifest,
  readRuntimeFile,
  shareRuntimeFile,
  stageConversationFile,
} from './runtime-file'
import { parseRuntimeFile } from './runtime-file-codec'

import type {
  ConversationFileEntry,
  ConversationFileManifest,
} from '@/mexerica/conversation-move/files-manifest'

let conversation: Record<string, unknown> | null
let calls = 0
let presence: { status?: Record<string, boolean> } | undefined
const endpoint = { runtimeId: 'r', url: 'wss://agent.test/acp', authKey: 'fixture' }

useAgentDeviceStore({
  getAgentDevice: async (userId: string, deviceId: string) => ({
    userId,
    deviceId,
    ...(deviceId === 'managed'
      ? { cloudWork: { teamId: 'team', workId: 'job', agentOnly: true } }
      : {}),
  }),
})
useAgentDb({ getReadableConversation: async () => conversation })
useLocalRuntimePresence({
  runtimePresenceStore: () => ({ get: async () => presence }),
})
const installRuntimeCatalog = useRuntimeCatalog({
  requireRuntimeInstance: async () => ({
    id: 'r',
    provider: 'codex',
    status: 'active',
    kind: 'development',
  }),
  developmentRuntimeEndpoint: () => endpoint,
})
let restore = () => {}

afterEach(() => restore())

beforeEach(() => {
  const acquire = spyOn(controlRegistry, 'acquire').mockResolvedValue({
    runJob: async (request: { stdin: string }) => {
      calls++
      expect(JSON.parse(request.stdin).params).toEqual({
        path: 'report.md',
        workspace: '/workspace',
        action: 'read',
        sessionId: 's',
        sessionHomeEpoch: conversation?.sessionHomeEpoch ?? 0,
      })

      return { stdout: JSON.stringify({ name: 'report.md', data: 'aGk=', size: 2 }) }
    },
  } as unknown as Awaited<ReturnType<typeof controlRegistry.acquire>>)
  const jobs = spyOn(controlRegistry, 'runtimeJobs').mockReturnValue(['panel'])

  restore = () => {
    acquire.mockRestore()
    jobs.mockRestore()
  }
  calls = 0
  presence = undefined
  conversation = { sessionId: 's', userId: 'owner', teamId: 'team', runtimeId: 'r' }
})

test('reads the requested source through its panel job', async () => {
  expect(await readRuntimeFile('team', 'owner', 'r', 's', 'report.md')).toEqual({
    name: 'report.md',
    data: 'aGk=',
    size: 2,
  })
  expect(calls).toBe(1)
})

test('rejects another viewer, team and unrelated runtime before reading', async () => {
  for (const value of [
    null,
    { userId: 'someone', teamId: 'team', runtimeId: 'r' },
    { userId: 'owner', teamId: 'other', runtimeId: 'r' },
    { userId: 'owner', teamId: 'team', runtimeId: 'other' },
  ]) {
    conversation = value
    await expect(readRuntimeFile('team', 'owner', 'r', 's', 'report.md')).rejects.toThrow()
  }
  expect(calls).toBe(0)
})

test('a moved conversation reads the original runtime without redirecting', async () => {
  conversation = {
    userId: 'owner',
    teamId: 'team',
    runtimeId: 'new',
    previousRuntimeUrls: [endpoint.url],
  }
  expect((await readRuntimeFile('team', 'owner', 'r', 's', 'report.md')).name).toBe('report.md')
})

test('maps file errors and rejects malformed runtime responses', () => {
  expect(() => parseRuntimeFile('{"error":"file_not_found"}')).toThrow('no longer exists')
  expect(() => parseRuntimeFile('{"error":"file_too_large"}')).toThrow('750 KiB')
  for (const value of ['garbage', 'null', '{}', '{"name":"x","size":99,"data":"aGk="}'])
    expect(() => parseRuntimeFile(value)).toThrow()
})

test('a large file is sized, uploaded to a new download transfer, then finalized', async () => {
  restore()
  const params: Record<string, unknown>[] = []
  const acquire = spyOn(controlRegistry, 'acquire').mockResolvedValue({
    runJob: async (request: { stdin: string; timeoutMs: number }) => {
      params.push({ ...JSON.parse(request.stdin).params, timeoutMs: request.timeoutMs })

      return { stdout: JSON.stringify({ name: 'clip.mp4', size: 46_000_000 }) }
    },
  } as unknown as Awaited<ReturnType<typeof controlRegistry.acquire>>)
  const jobs = spyOn(controlRegistry, 'runtimeJobs').mockReturnValue(['panel'])
  const create = spyOn(transfers, 'createTransfer').mockResolvedValue({
    groupId: 'g',
    direction: 'download',
    status: 'pending',
    expiresAt: '',
    files: [
      {
        id: 'f',
        fileName: 'clip.mp4',
        relPath: 'clip.mp4',
        uploadUrl: 'https://s3/put',
        expiresAt: '',
      },
    ],
  })
  const finalize = spyOn(transfers, 'finalizeTransfer').mockResolvedValue({
    status: 'ready',
  } as Awaited<ReturnType<typeof transfers.finalizeTransfer>>)
  const resolve = spyOn(transfers, 'resolveDownloads').mockResolvedValue({
    files: [{ downloadUrl: 'https://s3/get' }],
  } as Awaited<ReturnType<typeof transfers.resolveDownloads>>)

  restore = () => {
    for (const spy of [acquire, jobs, create, finalize, resolve]) spy.mockRestore()
  }
  conversation = {
    sessionId: 's',
    userId: 'owner',
    teamId: '0123456789abcdef01234567',
    runtimeId: 'r',
  }

  expect(
    await shareRuntimeFile('0123456789abcdef01234567', 'owner', 'r', 's', '/data/clip.mp4'),
  ).toEqual({
    groupId: 'g',
    fileId: 'f',
    fileName: 'clip.mp4',
    size: 46_000_000,
    url: 'https://s3/get',
  })
  expect(
    params.map(({ action, url, size, timeoutMs }) => ({ action, url, size, timeoutMs })),
  ).toEqual([
    { action: 'stat', url: undefined, size: undefined, timeoutMs: 10_000 },
    { action: 'upload', url: 'https://s3/put', size: 46_000_000, timeoutMs: 110_000 },
  ])
  expect(create.mock.calls[0]?.[1]).toBe('download')
  // The user's own transfer: no download card in the conversation.
  expect(create.mock.calls[0]?.[0].sessionId).toBeUndefined()
})

test('a local runtime without conversation files refuses a manifest with 409', async () => {
  const runtimeId = 'local_owner_device'

  installRuntimeCatalog({
    requireRuntimeInstance: async () => ({
      id: runtimeId,
      provider: 'codex',
      status: 'active',
      kind: 'local',
    }),
  })
  conversation = { sessionId: 's', userId: 'owner', teamId: 'team', runtimeId }
  presence = { status: { fileImport: true } }
  const error = await conversationFileManifest('team', 'owner', runtimeId, 's').then(
    () => null,
    (err: unknown) => err as { status?: number; code?: string; message?: string },
  )

  expect(error?.status).toBe(409)
  expect(error?.code).toBe('conversation_files_unsupported')
  expect(error?.message).toBe('Update the Desktop on that computer to move conversation files.')
})

test('the manifest codec accepts a valid manifest and rejects malformed entries', () => {
  const entry: ConversationFileEntry = {
    area: 'home',
    path: 'notes/a.txt',
    size: 2,
    sha256: '0'.repeat(64),
  }
  const output = (patch: Record<string, unknown> = {}) =>
    JSON.stringify({ files: [entry], count: 1, bytes: 2, skipped: 0, ...patch })
  const valid = parseConversationFileManifest(output())

  expect(valid).toEqual({
    files: [entry],
    count: 1,
    bytes: 2,
    skipped: 0,
  } satisfies ConversationFileManifest)
  expect(
    parseConversationFileManifest(
      output({ files: [], count: 0, bytes: 0, skipped: 0, overLimit: 'files' }),
    ).overLimit,
  ).toBe('files')

  for (const patch of [
    { files: [{ ...entry, area: 'workspace' }] },
    { files: [{ ...entry, path: '.aws/credentials' }] },
    { files: [{ ...entry, path: '../escape' }] },
    { files: [{ ...entry, path: '/etc/passwd' }] },
    { files: [{ ...entry, path: 'a\\b' }] },
    { files: [{ ...entry, path: '' }] },
    { files: [{ ...entry, path: 'mexerica-secret-1' }] },
    { files: [{ ...entry, path: 'a'.repeat(1025) }] },
    { files: [{ ...entry, size: -1 }] },
    { files: [{ ...entry, size: 25 * 1024 * 1024 + 1 }] },
    { files: [{ ...entry, size: 1.5 }] },
    { files: [{ ...entry, sha256: 'A'.repeat(64) }] },
    { files: [{ ...entry, sha256: '0'.repeat(63) }] },
    { files: [entry, entry], count: 2, bytes: 4 },
    { count: 2 },
    { bytes: 3 },
    { skipped: -1 },
    { overLimit: 'other' },
    { overLimit: 'files' },
  ])
    expect(() => parseConversationFileManifest(output(patch))).toThrow()
  expect(() => parseConversationFileManifest('garbage')).toThrow()
  expect(() => parseConversationFileManifest('{"error":"forbidden_path"}')).toThrow()
  expect(() => parseConversationFileManifest('{"error":"file_changed"}')).toThrow('A file changed')
})

test('stages conversation files with area home and the imported prefix', async () => {
  restore()
  const params: Record<string, unknown>[] = []
  const acquire = spyOn(controlRegistry, 'acquire').mockResolvedValue({
    runJob: async (request: { stdin: string }) => {
      const parsed = JSON.parse(request.stdin).params as Record<string, unknown>

      params.push(parsed)

      return { stdout: JSON.stringify({ name: 'a.txt', size: 2 }) }
    },
  } as unknown as Awaited<ReturnType<typeof controlRegistry.acquire>>)
  const jobs = spyOn(controlRegistry, 'runtimeJobs').mockReturnValue(['panel'])
  const create = spyOn(transfers, 'createTransfer').mockResolvedValue({
    groupId: 'g',
    direction: 'download',
    status: 'pending',
    expiresAt: '',
    files: [
      {
        id: 'f',
        fileName: 'a.txt',
        relPath: 'a.txt',
        uploadUrl: 'https://s3/put',
        expiresAt: '',
      },
    ],
  })
  const finalize = spyOn(transfers, 'finalizeTransfer').mockResolvedValue({
    status: 'ready',
  } as Awaited<ReturnType<typeof transfers.finalizeTransfer>>)
  const resolve = spyOn(transfers, 'resolveDownloads').mockResolvedValue({
    files: [{ downloadUrl: 'https://s3/get' }],
  } as Awaited<ReturnType<typeof transfers.resolveDownloads>>)

  restore = () => {
    for (const spy of [acquire, jobs, create, finalize, resolve]) spy.mockRestore()
  }
  conversation = {
    sessionId: 's',
    userId: 'owner',
    teamId: '0123456789abcdef01234567',
    runtimeId: 'r',
  }

  expect(
    await stageConversationFile('0123456789abcdef01234567', 'owner', 'r', 's', {
      area: 'home',
      path: 'notes/a.txt',
    }),
  ).toEqual({ groupId: 'g', url: 'https://s3/get', size: 2 })
  expect(
    await stageConversationFile('0123456789abcdef01234567', 'owner', 'r', 's', {
      area: 'imported',
      path: 'notes/a.txt',
    }),
  ).toEqual({ groupId: 'g', url: 'https://s3/get', size: 2 })
  expect(params.map(({ action, path, area }) => ({ action, path, area }))).toEqual([
    { action: 'stat', path: 'notes/a.txt', area: 'home' },
    { action: 'upload', path: 'notes/a.txt', area: 'home' },
    { action: 'stat', path: 'imported/s/notes/a.txt', area: undefined },
    { action: 'upload', path: 'imported/s/notes/a.txt', area: undefined },
  ])
  await expect(
    stageConversationFile('0123456789abcdef01234567', 'owner', 'r', 's', {
      area: 'imported',
      path: '../escape',
    }),
  ).rejects.toThrow('Invalid file path')
})

test('a cloud job never gives its owner interactive access to files', async () => {
  const runtimeId = 'local_owner_managed'

  conversation = { sessionId: 's', userId: 'owner', teamId: 'team', runtimeId }
  await expect(conversationFileManifest('team', 'owner', runtimeId, 's')).rejects.toMatchObject({
    status: 403,
    code: 'managed_computer_agent_only',
  })
  expect(calls).toBe(0)
})
