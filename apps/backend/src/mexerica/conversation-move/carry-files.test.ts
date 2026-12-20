// MEP-1353: the worker that imports a moved conversation's staged files on the destination.
import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as runtimeFile from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import {
  carryDestinationPath,
  retryConversationFileMove,
  runConversationFileImport,
  stageConversationMoveFiles,
  sweepConversationFileImports,
} from './carry-files'
import { conversationFileMoves } from './store'

import type { ConversationFileManifest } from './files-manifest'
import type { ConversationFileMove } from './store'
import type * as dbActual from '@/lib/db'

const TEAM = '0123456789abcdef01234567'
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

type ManifestFn = (
  teamId: string,
  userId: string,
  runtimeId: string,
  sessionId: string,
) => Promise<ConversationFileManifest>
type StageFn = (
  teamId: string,
  userId: string,
  runtimeId: string,
  sessionId: string,
  file: { area: 'home' | 'imported'; path: string },
) => Promise<{ groupId: string; url: string; size: number }>

let memory = portabilityDb()
let resolveCalls: { scope: unknown; groupId: string }[] = []
let resolveImpl: (groupId: string) => Promise<{ files: { downloadUrl?: string }[] }>
let importCalls: Parameters<typeof runtimeFile.importRuntimeFile>[0][] = []
let importImpl: (input: Parameters<typeof runtimeFile.importRuntimeFile>[0]) => Promise<void>
let manifestCalls = 0
let stageCalls = 0
let manifestImpl: ManifestFn = async (_teamId, _userId, _runtimeId, _sessionId) => ({
  files: [],
  count: 0,
  bytes: 0,
  skipped: 0,
})
let stageImpl: StageFn = async (_teamId, _userId, _runtimeId, _sessionId, _file) => ({
  groupId: 'group',
  url: 'https://storage.test/get',
  size: 0,
})
let restore = () => {}

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useFileTransferService({
  resolveDownloads: (scope, groupId) => {
    resolveCalls.push({ scope, groupId })

    return resolveImpl(groupId)
  },
})

function seedConversation(runtimeId = 'new') {
  memory.rows('agent_conversations').push({
    sessionId: 'session-1',
    teamId: TEAM,
    userId: 'owner',
    runtimeId,
  })
}

function record(overrides: Partial<ConversationFileMove> = {}): ConversationFileMove {
  const now = new Date()

  return {
    _id: 'move-1',
    teamId: TEAM,
    userId: 'owner',
    sessionId: 'session-1',
    fromRuntimeId: 'old',
    toRuntimeId: 'new',
    sourceHomeEpoch: 2,
    files: [
      {
        area: 'home',
        path: 'notes/a.txt',
        size: 5,
        sha256: sha256('hello'),
        groupId: 'g-home',
        state: 'staged',
      },
      {
        area: 'imported',
        path: 'sub/b.bin',
        size: 3,
        sha256: sha256('bin'),
        groupId: 'g-import',
        state: 'staged',
      },
    ],
    status: 'importing',
    createdAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
    ...overrides,
  }
}

function seedRecord(overrides: Partial<ConversationFileMove> = {}) {
  const stored = record(overrides)

  memory.rows('mexerica_conversation_file_moves').push(stored)

  return stored
}

const savedRecord = () => conversationFileMoves().findOne({ _id: 'move-1' })
const savedConversation = () =>
  memory.rows('agent_conversations').find((row) => row.sessionId === 'session-1')

beforeEach(() => {
  memory = portabilityDb()
  resolveCalls = []
  importCalls = []
  manifestCalls = 0
  stageCalls = 0
  resolveImpl = async (groupId) => ({
    files: [{ downloadUrl: `https://storage.test/${groupId}` }],
  })
  importImpl = async (input) => {
    importCalls.push(input)
  }
  manifestImpl = async () => ({ files: [], count: 0, bytes: 0, skipped: 0 })
  stageImpl = async () => ({ groupId: 'group', url: 'https://storage.test/get', size: 0 })
  const imported = spyOn(runtimeFile, 'importRuntimeFile').mockImplementation((input) =>
    importImpl(input),
  )
  const manifest = spyOn(runtimeFile, 'conversationFileManifest').mockImplementation(
    (teamId, userId, runtimeId, sessionId) => {
      manifestCalls++

      return manifestImpl(teamId, userId, runtimeId, sessionId)
    },
  )
  const stage = spyOn(runtimeFile, 'stageConversationFile').mockImplementation(
    (teamId, userId, runtimeId, sessionId, file) => {
      stageCalls++

      return stageImpl(teamId, userId, runtimeId, sessionId, file)
    },
  )

  restore = () => {
    imported.mockRestore()
    manifest.mockRestore()
    stage.mockRestore()
  }
})

afterEach(() => restore())

test('imports home and imported files to their destination paths and marks the conversation', async () => {
  seedConversation()
  seedRecord()
  await runConversationFileImport('move-1')

  expect(importCalls).toEqual([
    {
      teamId: TEAM,
      userId: 'owner',
      runtimeId: 'new',
      sessionId: 'session-1',
      destination: 'home-2/notes/a.txt',
      url: 'https://storage.test/g-home',
      size: 5,
      sha256: sha256('hello'),
    },
    {
      teamId: TEAM,
      userId: 'owner',
      runtimeId: 'new',
      sessionId: 'session-1',
      destination: 'sub/b.bin',
      url: 'https://storage.test/g-import',
      size: 3,
      sha256: sha256('bin'),
    },
  ])
  for (const call of importCalls) {
    expect(call.destination.startsWith('/')).toBe(false)
    expect(call.destination.split('/')).not.toContain('..')
  }
  for (const call of resolveCalls) {
    expect(call.scope).toEqual({ teamId: new ObjectId(TEAM), userId: 'owner' })
  }
  expect(resolveCalls.map((call) => call.groupId)).toEqual(['g-home', 'g-import'])
  const saved = await savedRecord()

  expect(saved?.status).toBe('done')
  expect(saved?.files.map((file) => file.state)).toEqual(['delivered', 'delivered'])
  expect(savedConversation()?.mexericaMovedFiles).toMatchObject({
    folder: 'imported/session-1',
    at: expect.any(Date),
  })
})

test('a network failure keeps the record importing and the sweep retries from the staged copy', async () => {
  seedConversation()
  seedRecord()
  let offline = true

  importImpl = async (input) => {
    importCalls.push(input)
    if (input.destination === 'sub/b.bin' && offline)
      throw new AppError(503, 'runtime_offline', 'The computer is offline.')
  }
  await runConversationFileImport('move-1')

  let saved = await savedRecord()

  expect(saved?.status).toBe('importing')
  expect(saved?.retryAfter?.getTime() ?? 0).toBeGreaterThan(Date.now())
  expect(saved?.files.map((file) => file.state)).toEqual(['delivered', 'staged'])
  expect(importCalls).toHaveLength(2)
  expect(resolveCalls).toHaveLength(2)
  offline = false
  await sweepConversationFileImports()
  expect(importCalls).toHaveLength(2)
  await conversationFileMoves().updateOne(
    { _id: 'move-1' },
    { $set: { retryAfter: new Date(Date.now() - 1_000) } },
  )
  await sweepConversationFileImports()
  expect(importCalls).toHaveLength(3)
  expect(importCalls[2]?.destination).toBe('sub/b.bin')
  saved = await savedRecord()
  expect(saved?.status).toBe('done')
  expect(saved?.files.map((file) => file.state)).toEqual(['delivered', 'delivered'])
  expect(manifestCalls).toBe(0)
  expect(stageCalls).toBe(0)
  expect(savedConversation()?.mexericaMovedFiles?.folder).toBe('imported/session-1')
})

test('a sha mismatch marks that file failed and continues to partial', async () => {
  seedConversation()
  seedRecord()
  importImpl = async (input) => {
    importCalls.push(input)
    if (input.destination === 'home-2/notes/a.txt')
      throw new AppError(409, 'file_import_failed', 'The file did not match its hash.')
  }
  await runConversationFileImport('move-1')

  const saved = await savedRecord()

  expect(saved?.status).toBe('partial')
  expect(saved?.files.map((file) => file.state)).toEqual(['failed', 'delivered'])
  expect(savedConversation()?.mexericaMovedFiles?.folder).toBe('imported/session-1')
})

test('all files failing ends the record as failed without marking the conversation', async () => {
  seedConversation()
  seedRecord({
    files: [
      {
        area: 'home',
        path: 'a.txt',
        size: 1,
        sha256: sha256('a'),
        groupId: 'g',
        state: 'staged',
      },
    ],
  })
  importImpl = async () => {
    throw new AppError(409, 'file_import_failed', 'The file did not match its hash.')
  }
  await runConversationFileImport('move-1')

  const saved = await savedRecord()

  expect(saved?.status).toBe('failed')
  expect(savedConversation()?.mexericaMovedFiles).toBeUndefined()
})

test('retrying a failed record imports its failed staged files again', async () => {
  seedConversation()
  seedRecord({
    files: [
      {
        area: 'home',
        path: 'a.txt',
        size: 1,
        sha256: sha256('a'),
        groupId: 'g',
        state: 'staged',
      },
    ],
  })
  importImpl = async () => {
    throw new AppError(409, 'file_import_unsupported', 'Update the destination Desktop.')
  }
  await runConversationFileImport('move-1')
  expect((await savedRecord())?.status).toBe('failed')

  importImpl = async (input) => {
    importCalls.push(input)
  }
  const retried = await retryConversationFileMove(TEAM, 'owner', 'session-1')

  expect(retried?.status).toBe('importing')
  expect(retried?.files.map((file) => file.state)).toEqual(['staged'])
  await runConversationFileImport('move-1')

  expect((await savedRecord())?.status).toBe('done')
  expect(importCalls).toHaveLength(1)
  expect(manifestCalls).toBe(0)
  expect(stageCalls).toBe(0)
})

test('an unsafe destination path fails the file instead of importing it', async () => {
  seedConversation()
  seedRecord({
    files: [
      {
        area: 'home',
        path: '../escape',
        size: 1,
        sha256: sha256('a'),
        groupId: 'g',
        state: 'staged',
      },
    ],
  })
  await runConversationFileImport('move-1')

  expect(importCalls).toEqual([])
  expect((await savedRecord())?.status).toBe('failed')
})

test('a conversation moved again supersedes the record and imports nothing', async () => {
  seedConversation('third')
  seedRecord()
  await runConversationFileImport('move-1')

  expect(importCalls).toEqual([])
  const saved = await savedRecord()

  expect(saved?.status).toBe('superseded')
  expect(savedConversation()?.mexericaMovedFiles).toBeUndefined()
})

test('a held lease keeps a second worker from importing the same files', async () => {
  seedConversation()
  seedRecord({
    files: [
      {
        area: 'imported',
        path: 'a.txt',
        size: 5,
        sha256: sha256('hello'),
        groupId: 'g-home',
        state: 'staged',
      },
    ],
  })
  let release!: () => void
  let entered!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  const seen: string[] = []

  importImpl = async (input) => {
    importCalls.push(input)
    seen.push(input.destination)
    entered()
    await gate
  }
  const first = runConversationFileImport('move-1')

  await started
  await runConversationFileImport('move-1')
  expect(seen).toEqual(['a.txt'])
  release()
  await first
  expect(importCalls).toHaveLength(1)
  expect((await savedRecord())?.status).toBe('done')
})

test('an expired record ends expired without importing', async () => {
  seedConversation()
  seedRecord({ expiresAt: new Date(Date.now() - 1_000) })
  await sweepConversationFileImports()

  expect(importCalls).toEqual([])
  expect((await savedRecord())?.status).toBe('expired')
  expect((await savedRecord())?.retryAfter).toBeUndefined()
})

test('the destination path helper keeps relative paths and scopes home files by epoch', () => {
  expect(carryDestinationPath({ sourceHomeEpoch: 0 }, { area: 'home', path: 'a/b' })).toBe(
    'home-0/a/b',
  )
  expect(carryDestinationPath({ sourceHomeEpoch: 2 }, { area: 'home', path: 'a/b' })).toBe(
    'home-2/a/b',
  )
  expect(carryDestinationPath({ sourceHomeEpoch: 2 }, { area: 'imported', path: 'a/b' })).toBe(
    'a/b',
  )
})

describe('stageConversationMoveFiles', () => {
  const input = {
    teamId: TEAM,
    userId: 'owner',
    sessionId: 'session-1',
    fromRuntimeId: 'old',
    toRuntimeId: 'new',
    sourceHomeEpoch: 2,
  }

  test('stages each file, stores only its group id and checkpoints it', async () => {
    manifestImpl = async () => ({
      files: [
        { area: 'home', path: 'notes/a.txt', size: 5, sha256: sha256('hello') },
        { area: 'imported', path: 'sub/b.bin', size: 3, sha256: sha256('bin') },
      ],
      count: 2,
      bytes: 8,
      skipped: 0,
    })
    stageImpl = async (_team, _user, _runtime, _session, file) => ({
      groupId: file.area === 'home' ? 'g-home' : 'g-import',
      url: 'https://storage.test/private-signed-url',
      size: file.area === 'home' ? 5 : 3,
    })
    const summary = await stageConversationMoveFiles(input)
    const saved = await conversationFileMoves().findOne({ _id: summary.moveId })

    expect(summary).toEqual({
      moveId: summary.moveId,
      count: 2,
      bytes: 8,
      status: 'staging',
    })
    expect(saved?.files).toEqual([
      {
        area: 'home',
        path: 'notes/a.txt',
        size: 5,
        sha256: sha256('hello'),
        state: 'staged',
        groupId: 'g-home',
      },
      {
        area: 'imported',
        path: 'sub/b.bin',
        size: 3,
        sha256: sha256('bin'),
        state: 'staged',
        groupId: 'g-import',
      },
    ])
    expect(JSON.stringify(saved)).not.toContain('private-signed-url')
  })

  test('an over-limit manifest refuses with conversation_files_over_limit and creates no record', async () => {
    manifestImpl = async () => ({
      files: [],
      count: 2,
      bytes: 8,
      skipped: 0,
      overLimit: 'total',
    })
    await expect(stageConversationMoveFiles(input)).rejects.toMatchObject({
      status: 409,
      code: 'conversation_files_over_limit',
    })
    expect(memory.rows('mexerica_conversation_file_moves')).toEqual([])
  })

  test('a staged size mismatch aborts and marks the record failed', async () => {
    manifestImpl = async () => ({
      files: [{ area: 'home', path: 'notes/a.txt', size: 5, sha256: sha256('hello') }],
      count: 1,
      bytes: 5,
      skipped: 0,
    })
    stageImpl = async () => ({ groupId: 'g-home', url: 'https://storage.test/get', size: 4 })
    await expect(stageConversationMoveFiles(input)).rejects.toMatchObject({
      status: 409,
      code: 'file_changed',
    })
    expect(memory.rows('mexerica_conversation_file_moves')[0]?.status).toBe('failed')
  })
})
