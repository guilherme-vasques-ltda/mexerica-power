// Folders that exist while empty, and the ones every Drive starts with (MEP-1805).
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth } from '@/middleware/auth'

import { storageContext } from '../bot-storage/context'
import * as storage from '../bot-storage/files'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'

import { DEFAULT_FOLDERS, seededFolders } from './default-folders'
import { keepDocumentFolder } from './folders'
import { createBotDocument } from './service'
import { documents } from './storage'

import type { DriveDoc, DriveInput } from './contract'
import type { BotStorageContext } from '../bot-storage/files'
import type { AgentConversation } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const team = id()
const [owner, editor, viewer] = [id(), id(), id()] as const
const people = [owner, editor, viewer]
const sessions = new Map<string, string>()
const bot = { teamId: team, userId: editor, sessionId: crypto.randomUUID() }
const teamDrive = `/teams/${team}/mexerica-storage`
const personal = `/teams/${team}/personal/mexerica-storage`
const botDrive = `/bots/${bot.sessionId}/mexerica-storage`
const docs = `/teams/${team}/drive/documents`
const original = config.mexericaBotStorage
let root = ''
let ctx: BotStorageContext
const deps = { context: () => ctx }
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)

type Listing = {
  files: { id: string; name: string }[]
  folders: string[]
  canWrite: boolean
  lockedFolders?: string[]
  fileLinks?: boolean
}

function call(user: string, path: string, method = 'GET', body?: unknown, locale?: string) {
  return app.request(`/agent${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${sessions.get(user) ?? ''}`,
      'content-type': 'application/json',
      ...(locale ? { 'X-Atlas-Locale': locale } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function json<T>(request: Response | Promise<Response>, status = 200) {
  const res = await request
  const body: unknown = await res.json()

  expect(res.status, JSON.stringify(body)).toBe(status)

  return body as T
}

type Removed = { files: number; documents: number }
const sorted = (names: string[]) => names.toSorted((a, b) => a.localeCompare(b))

const list = (user: string, space: string, folder = '') =>
  json<Listing>(call(user, `${space}/files?folder=${encodeURIComponent(folder)}`))
const make = (user: string, space: string, folder: string) =>
  call(user, `${space}/folders`, 'POST', { folder })
const rename = (user: string, space: string, folder: string, to: string) =>
  call(user, `${space}/folders`, 'PATCH', { folder, to })
const remove = (user: string, space: string, folder: string) =>
  call(user, `${space}/folders?folder=${encodeURIComponent(folder)}`, 'DELETE')

async function upload(user: string, space: string, folder: string, name = 'a.txt') {
  const { file, upload: target } = await json<{ file: { id: string }; upload: { url: string } }>(
    call(user, `${space}/files`, 'POST', { folder, name, size: 1 }),
    201,
  )
  const put = await app.request(new URL(target.url).pathname, { method: 'PUT', body: 'x' })

  expect(put.status).toBe(200)

  return file.id
}

const write = (user: string, input: Partial<DriveInput>) =>
  json<DriveDoc>(
    call(user, docs, 'POST', {
      scope: 'personal',
      title: 'Doc',
      content: 'x',
      folder: '',
      template: false,
      ...input,
    }),
    201,
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('Drive folders on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use the test Mongo URI and a test database')
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'drive-folders-'))
    const now = new Date()

    for (const user of people) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: user === owner ? 'pt-BR' : 'en-US',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      sessions.set(user, await createUserSession(user))
    }
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Drive',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(editor), role: 'EDITOR', joinedAt: now },
        { userId: new ObjectId(viewer), role: 'VIEWER', joinedAt: now },
      ],
    })
  })

  beforeEach(async () => {
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      dir: root,
      maxFileBytes: 1024,
      freeBytes: null,
      device: false,
      managed: null,
      s3: false,
      driveServerDisk: true,
    }
    ctx = storageContext()
    await agentConversations().insertOne({
      sessionId: bot.sessionId,
      teamId: team,
      userId: editor,
      title: 'Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      generalAccess: 'none',
      avatar: 'x',
    } as unknown as AgentConversation)
  })

  afterEach(async () => {
    config.mexericaBotStorage = original
    await documents().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: team })
    await storageSpaces().deleteMany({ teamId: team })
    await storageUsage().deleteMany({ _id: { $in: people } })
  })

  afterAll(async () => {
    if (!root) return
    await teams().deleteMany({ _id: new ObjectId(team) })
    await userSessions().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((user) => new ObjectId(user)) } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('an empty folder stays, and two people making it at once keep one', async () => {
    await list(editor, teamDrive)
    const made = await Promise.all([owner, editor].map((u) => make(u, teamDrive, 'Clientes/Ana')))

    expect(new Set(made.map((res) => res.status))).toEqual(new Set([200, 201]))
    expect((await list(viewer, teamDrive)).folders.filter((f) => f === 'Clientes')).toHaveLength(1)
    expect((await list(viewer, teamDrive, 'Clientes')).folders).toEqual(['Ana'])
    const file = await upload(editor, teamDrive, 'Só um')

    await json(call(editor, `${teamDrive}/files/${file}/trash`, 'POST'))
    expect((await list(editor, teamDrive)).folders).toContain('Só um')
    for (const bad of ['a//b', '../x', 'a?', ''])
      expect((await make(editor, teamDrive, bad)).status, bad).toBe(400)
  })

  test('someone who can only read changes no folder', async () => {
    await json(make(editor, teamDrive, 'Contratos'), 201)
    for (const request of [
      make(viewer, teamDrive, 'Outra'),
      rename(viewer, teamDrive, 'Contratos', 'Meus'),
      remove(viewer, teamDrive, 'Contratos'),
    ])
      expect((await request).status).toBe(403)
    const seen = await list(viewer, teamDrive)

    expect(seen.canWrite).toBe(false)
    expect(seen.folders).toContain('Contratos')
    expect(seen.folders).not.toContain('Outra')
  })

  test('renaming takes subfolders, files, trash and documents, and never merges', async () => {
    await json(make(editor, teamDrive, 'A.b/vazia'), 201)
    await upload(editor, teamDrive, 'A.b/sub')
    await upload(editor, teamDrive, 'Axb')
    const trashed = await upload(editor, teamDrive, 'A.b', 'lixo.txt')

    await json(call(editor, `${teamDrive}/files/${trashed}/trash`, 'POST'))
    const doc = await write(owner, { scope: 'team', folder: 'A.b/sub' })
    const mine = await write(editor, { folder: 'A.b' })

    expect((await rename(editor, teamDrive, 'A.b', 'Axb')).status).toBe(409)
    expect((await rename(editor, teamDrive, 'A.b', 'A.b/dentro')).status).toBe(400)
    await json(rename(editor, teamDrive, 'A.b', 'Clientes/$novo 🍊'))
    const top = (await list(editor, teamDrive)).folders

    expect(top).not.toContain('A.b')
    expect(top).toContain('Axb')
    expect(sorted((await list(editor, teamDrive, 'Clientes/$novo 🍊')).folders)).toEqual([
      'sub',
      'vazia',
    ])
    expect((await list(editor, teamDrive, 'Clientes/$novo 🍊/sub')).files).toHaveLength(1)
    expect((await storageFiles().findOne({ _id: trashed }))?.folder).toBe('Clientes/$novo 🍊')
    const after = await documents().findOne({ _id: doc.id })

    expect(after?.head).toMatchObject({ folder: 'Clientes/$novo 🍊/sub', version: 1 })
    expect(after?.sequence).toBe(2)
    expect((await documents().findOne({ _id: mine.id }))?.head.folder).toBe('A.b')
  })

  test('a document open during a rename is saved in the renamed folder', async () => {
    const doc = await write(editor, { scope: 'team', folder: 'Antes/sub' })
    const save = (version: number, change: Partial<DriveInput>) =>
      json<DriveDoc>(
        call(editor, `${docs}/${doc.id}`, 'PATCH', {
          version,
          change: {
            action: 'edit',
            title: 'Doc',
            content: 'x',
            folder: 'Antes/sub',
            template: false,
            ...change,
          },
        }),
      )

    await json(rename(editor, teamDrive, 'Antes', 'Meio'))
    await json(rename(editor, teamDrive, 'Meio', 'Depois'))
    expect((await save(1, { content: 'y' })).folder).toBe('Depois/sub')
    expect((await save(2, { content: 'z' })).folder).toBe('Depois/sub')
    expect((await save(3, { content: 'z', folder: 'Meio/sub' })).folder).toBe('Meio/sub')
    await json(rename(editor, teamDrive, 'Meio', 'Fim'))
    expect((await save(4, { content: 'w', folder: 'Outra' })).folder).toBe('Outra')
    expect((await save(5, { content: 'v', folder: 'Meio/sub' })).folder).toBe('Meio/sub')
  })

  test('keeping the folder a document left neither changes who pays nor fails the save', async () => {
    const doc = await write(editor, { scope: 'team', folder: 'Vazia' })
    const row = (await documents().findOne({ _id: doc.id }))!
    const key = { teamId: team, kind: 'team' as const, ref: team }

    await storage.ensureSpace({ ...key, payerUserId: owner })
    await keepDocumentFolder(row, editor, 'Vazia')
    const space = await storageSpaces().findOne(key)

    expect(space?.payerUserId).toBe(owner)
    expect(space?.folders).toContain('Vazia')
    await storageSpaces().deleteOne(key)
    const broken = spyOn(storage, 'ensureSpace').mockRejectedValue(new Error('offline'))

    try {
      await keepDocumentFolder(row, editor, 'Vazia')
      expect(broken).toHaveBeenCalledTimes(1)
    } finally {
      broken.mockRestore()
    }
  })

  test('deleting a folder keeps its files in the trash and archives its documents', async () => {
    const file = await upload(editor, teamDrive, 'Velho/sub')
    const kept = await upload(editor, teamDrive, 'Velho 2')
    const doc = await write(editor, { scope: 'team', folder: 'Velho' })

    expect(await json<Removed>(remove(editor, teamDrive, 'Velho'))).toEqual({
      files: 1,
      documents: 1,
    })
    expect((await list(editor, teamDrive)).folders).not.toContain('Velho')
    expect((await documents().findOne({ _id: doc.id }))?.archived).toBe(true)
    expect((await storageFiles().findOne({ _id: kept }))?.trashedAt).toBeUndefined()
    await json(call(editor, `${teamDrive}/files/${file}/restore`, 'POST'))
    expect((await list(editor, teamDrive, 'Velho')).folders).toEqual(['sub'])
  })

  test("in a personal Drive, a folder never reaches another person's documents", async () => {
    const shared = await write(owner, { folder: 'Comum' })

    await json(
      call(owner, `${docs}/${shared.id}`, 'PATCH', {
        version: 1,
        change: {
          action: 'share',
          expectedSequence: 1,
          grants: [{ kind: 'user', id: editor, role: 'editor' }],
        },
      }),
    )
    const mine = await write(editor, { folder: 'Comum' })

    expect(await json<Removed>(remove(editor, personal, 'Comum'))).toEqual({
      files: 0,
      documents: 1,
    })
    expect((await documents().findOne({ _id: shared.id }))?.archived).toBe(false)
    expect((await documents().findOne({ _id: mine.id }))?.archived).toBe(true)
  })

  test("a Bot's fixed folders stay, and it sees the folders its owner makes", async () => {
    for (const request of [
      make(editor, botDrive, 'Livre'),
      make(editor, botDrive, 'recebidos/x'),
      rename(editor, botDrive, 'artifacts', 'gerados/x'),
      remove(editor, botDrive, 'recebidos'),
    ])
      expect((await request).status).toBe(400)
    await json(make(editor, botDrive, 'artifacts/Relatórios'), 201)
    const space = await storageSpaces().findOne({ teamId: team, kind: 'bot' })

    expect(space?.defaultFoldersAt).toBeUndefined()
    expect((await storage.listFiles(space!, 'artifacts')).folders).toEqual(['Relatórios'])
    expect((await make(owner, botDrive, 'artifacts/x')).status).toBe(404)
    await createBotDocument(bot, { title: 'T', content: 'x', folder: 'artifacts/Relatórios' })
    expect((await remove(editor, botDrive, 'artifacts/Relatórios')).status).toBe(403)
    expect((await rename(editor, botDrive, 'artifacts/Relatórios', 'gerados/x')).status).toBe(403)
    expect((await list(editor, botDrive, 'artifacts')).folders).toContain('Relatórios')
  })

  test("a team's Drive starts with the folders in its owner's language, once", async () => {
    const lists = await Promise.all([viewer, editor].map((user) => list(user, teamDrive)))

    for (const { folders } of lists)
      expect(sorted(folders)).toEqual(sorted(DEFAULT_FOLDERS['pt-BR']))
    expect(sorted(lists[0]!.lockedFolders ?? [])).toEqual(sorted(DEFAULT_FOLDERS['pt-BR']))
    await upload(editor, teamDrive, 'Planilhas')
    expect((await remove(editor, teamDrive, 'Planilhas')).status).toBe(403)
    expect((await rename(editor, teamDrive, 'Imagens', 'Fotos')).status).toBe(403)
    expect((await rename(editor, teamDrive, 'Imagens', 'Outras/Imagens')).status).toBe(403)
    expect((await list(owner, teamDrive, 'Planilhas')).files).toHaveLength(1)
    await json(make(editor, teamDrive, 'Imagens/Imagens'), 201)
    await json(rename(editor, teamDrive, 'Imagens/Imagens', 'Imagens/Fotos'))
    await json(remove(editor, teamDrive, 'Imagens/Fotos'))
  })

  test('keeps existing names editable, protects previously seeded roots and skips lookalike subfolders', async () => {
    await json(make(editor, teamDrive, 'Imagens'), 201)
    const listed = await list(editor, teamDrive)

    expect(listed.lockedFolders).not.toContain('Imagens')
    await json(rename(editor, teamDrive, 'Imagens', 'Fotos'))
    await storageSpaces().updateOne(
      { teamId: team, kind: 'team' },
      { $unset: { systemFolders: '' } },
    )
    expect((await remove(editor, teamDrive, 'Planilhas')).status).toBe(403)
    await json(remove(editor, teamDrive, 'Fotos'))
  })

  test('a Drive seeded before the names were kept locks only what the seed made, for good', async () => {
    await upload(editor, teamDrive, 'Documentos')
    await list(editor, teamDrive)
    const filter = { teamId: team, kind: 'team' as const }

    await storageSpaces().updateOne(filter, {
      $unset: { systemFolders: '' },
      $push: { folders: 'Documentos' },
    })
    const locked = async () => sorted((await list(editor, teamDrive)).lockedFolders ?? [])
    const seeded = sorted(DEFAULT_FOLDERS['pt-BR'].filter((name) => name !== 'Documentos'))

    expect(await locked()).toEqual(seeded)
    expect((await storageSpaces().findOne(filter))?.systemFolders).toHaveLength(5)
    await json(rename(editor, teamDrive, 'Documentos', 'Images'))
    expect(await locked()).toEqual(seeded)
    expect((await remove(editor, teamDrive, 'Entregas')).status).toBe(403)
    await json(remove(editor, teamDrive, 'Images'))
  })

  test('a file link follows a move within its space and stops at the trash', async () => {
    const id = await upload(editor, teamDrive, 'A')
    const path = `${teamDrive}/files/${id}`

    expect((await list(viewer, teamDrive)).fileLinks).toBe(true)
    await json(call(editor, path, 'PATCH', { folder: 'B', name: 'Moved.txt' }))
    const seen = await json<Record<string, unknown>>(call(viewer, path))

    expect(seen).toMatchObject({ id, folder: 'B', name: 'Moved.txt' })
    for (const key of ['objectKey', 'url', 'ticket', 'location'])
      expect(seen).not.toHaveProperty(key)
    expect((await call(editor, `${personal}/files/${id}`)).status).toBe(404)
    await json(call(editor, `${path}/trash`, 'POST'))
    expect((await call(viewer, path)).status).toBe(404)
  })

  test('a copy has its own bytes, a free name and its own room, for whoever may write', async () => {
    const id = await upload(editor, teamDrive, 'A')
    const copy = (user: string, space: string, file: string, folder?: string) =>
      call(user, `${space}/files/${file}/copy`, 'POST', folder === undefined ? {} : { folder })
    const used = async () => (await storageUsage().findOne({ _id: owner }))?.bytes ?? 0
    const before = await used()
    const { file } = await json<{ file: { id: string; name: string; folder: string } }>(
      copy(editor, teamDrive, id),
      201,
    )

    expect(file).toMatchObject({ name: 'a (2).txt', folder: 'A' })
    expect(await used()).toBe(before + 1)
    const [first, second] = await Promise.all(
      [id, file.id].map((one) => storageFiles().findOne({ _id: one })),
    )

    expect(second!.objectKey).not.toBe(first!.objectKey)
    expect(second!.sha256).toBe(first!.sha256!)
    const elsewhere = await json<{ file: { name: string; folder: string } }>(
      copy(editor, teamDrive, id, 'B'),
      201,
    )

    expect(elsewhere.file).toMatchObject({ name: 'a.txt', folder: 'B' })
    expect((await copy(viewer, teamDrive, id)).status).toBe(403)
    expect((await copy(editor, personal, id)).status).toBe(404)
    expect((await copy(editor, teamDrive, id, '../x')).status).toBe(400)
    await json(call(editor, `${teamDrive}/files/${id}/trash`, 'POST'))
    expect((await copy(editor, teamDrive, id)).status).toBe(409)
  })

  test('a copy that does not match its original is dropped and takes no room', async () => {
    const id = await upload(editor, teamDrive, 'A')
    const before = await storageFiles().countDocuments({})

    await storageFiles().updateOne({ _id: id }, { $set: { sha256: 'other' } })
    const res = await call(editor, `${teamDrive}/files/${id}/copy`, 'POST', {})

    expect(res.status).toBe(409)
    expect(await storageFiles().countDocuments({})).toBe(before)
  })

  test('a Drive from before keeps what it had and gains only the missing folders', async () => {
    const file = await upload(editor, personal, 'imagens')

    await write(editor, { folder: 'Áudios e Videos/2026' })
    const res = await json<Listing>(call(editor, `${personal}/files`, 'GET', undefined, 'pt-BR'))

    expect(sorted(res.folders)).toEqual(
      sorted(['imagens', 'Documentos', 'Planilhas', 'Recebidos', 'Entregas']),
    )
    expect((await list(editor, personal, 'imagens')).files.map((f) => f.id)).toEqual([file])
  })
})

test('the seeded folders are told from others with the same names by where they sit', () => {
  const names = DEFAULT_FOLDERS['pt-BR']
  const [documents, sheets, images, media, received, deliverables] = names as [
    string,
    string,
    string,
    string,
    string,
    string,
  ]

  expect(seededFolders([])).toEqual([])
  expect(seededFolders(names)).toEqual(names)
  expect(seededFolders(['Images', ...names, 'Notas', 'Documents'])).toEqual(names)
  // Renamed keeps its place; removed closes the gap; made again goes to the end.
  expect(seededFolders([documents, 'Fotos', media, received, deliverables, images])).toEqual([
    documents,
    media,
    received,
    deliverables,
  ])
  expect(seededFolders([deliverables, documents, sheets, images, media, received])).toEqual([
    documents,
    sheets,
    images,
    media,
    received,
  ])
})

test('every language has six starting folders with valid, distinct names', () => {
  expect(Object.keys(DEFAULT_FOLDERS)).toHaveLength(21)
  for (const [language, names] of Object.entries(DEFAULT_FOLDERS)) {
    expect(new Set(names).size, language).toBe(6)
    for (const name of names) expect(name, language).not.toMatch(/[/\\:*?"<>|]|\.$|^\s|\s$/u)
  }
})
