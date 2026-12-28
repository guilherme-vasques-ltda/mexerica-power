import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { SEARCH_TEAM_DATA } from '@/mexerica/team-data/search-data'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { swap } from '../bot-storage/move-swap'
import { storageFiles, storageMoveItems, storageSpaces } from '../bot-storage/store'
import { trashFile } from '../bot-storage/trash'

import { deleteIndexedMessages, forgetFileText } from './forget-texts'
import { indexMessageBatch } from './indexer'
import { readFileText } from './file-reader'
import { requeueGivenUp } from './given-up'
import { ReaderStopped } from './limited-process'
import { PDF_LIMITS } from './pdf-reader'
import { queuePdfs, readNextPdf } from './pdf-queue'
import { searchTeamMessages } from './service'
import { attachmentTexts, messageSearchIndex, setupMessageSearchIndexes } from './store'
import { makePdf } from './test-pdf'

import type { PdfQueueDeps } from './pdf-queue'
import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile, StorageMoveItem } from '../bot-storage/types'
import type { AgentConversation } from '@/lib/agent/db/shared'

const database = Boolean(process.env.TEST_MONGODB_URI)
const id = () => new ObjectId().toHexString()
const ana = id()
const beto = id()
const caio = id()
let team = id()
const objects = new Map<string, Uint8Array<ArrayBuffer>>()
const deps: PdfQueueDeps = {
  source: () => ({
    presignDownload: (ref) =>
      Promise.resolve({ url: `https://store.test/${ref.key}`, expiresAt: new Date() }),
  }),
  fetch: (url) => {
    const bytes = objects.get(new URL(url).pathname.slice(1))

    return Promise.resolve(bytes ? new Response(bytes) : new Response('gone', { status: 404 }))
  },
}

async function chat(patch: Partial<AgentConversation> = {}) {
  const sessionId = crypto.randomUUID()
  const at = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Contratos',
    firstMessage: '',
    messageCount: 1,
    createdAt: at,
    lastActiveAt: at,
    ...patch,
  } as AgentConversation)

  return sessionId
}

const group = (sessionId: string, patch: Partial<AgentConversation> = {}) =>
  agentConversations().updateOne(
    { sessionId },
    { $set: { kind: 'channel', participantIds: [ana, beto], generalAccess: 'none', ...patch } },
  )

async function upload(
  files: Record<string, Uint8Array<ArrayBuffer>>,
  patch: { userId?: string; sessionId?: string; size?: number } = {},
) {
  const groupId = new ObjectId(randomBytes(12))
  const { size, ...owner } = patch
  const shared = {
    teamId: new ObjectId(team),
    storageProvider: 's3',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  }
  const items = Object.entries(files).map(([fileName, bytes]) => {
    const _id = new ObjectId()

    objects.set(_id.toHexString(), bytes)

    return {
      _id,
      groupId,
      fileName,
      declaredSize: size ?? bytes.byteLength,
      contentType: null,
      bucket: 'b',
      region: 'r',
      objectKey: _id.toHexString(),
      status: 'ready' as const,
      ...shared,
    }
  })

  await fileTransferGroups().insertOne({
    _id: groupId,
    userId: ana,
    direction: 'upload',
    status: 'ready',
    ...shared,
    ...owner,
  })
  await fileTransferItems().insertMany(items)

  return {
    groupId: groupId.toHexString(),
    names: Object.keys(files),
    fileId: items[0]!._id.toHexString(),
  }
}

const retryNow = () =>
  attachmentTexts().updateMany({ state: 'pending' }, { $set: { retryAt: new Date(0) } })

async function send(
  sessionId: string,
  file: { groupId: string; names: string[] },
  { by = ana, text = 'Segue o arquivo', messageId = crypto.randomUUID() } = {},
  reading = deps,
) {
  const at = new Date()
  const message = {
    messageId,
    index: 0,
    role: 'user' as const,
    parts: [
      { type: 'text', text },
      {
        type: 'transfer-upload',
        groupId: file.groupId,
        files: file.names.map((fileName) => ({ fileName })),
      },
    ],
    metadata: {
      version: 1 as const,
      sender: { type: 'user' as const, id: by, displayName: 'Pessoa' },
      source: 'nuphos' as const,
      sentAt: at.toISOString(),
    },
    createdAt: at,
    updatedAt: at,
  }

  await agentMessages().insertOne({ sessionId, userId: ana, ...message } as never)
  const indexed = { teamId: team, sessionId, ownerUserId: ana, messages: [message] }

  await indexMessageBatch(indexed)
  await queuePdfs(indexed, [0])
  while (await readNextPdf(reading)) await retryNow()

  return messageId
}

async function indexMessages(
  conversation: { teamId: string; sessionId: string; ownerUserId: string },
  lines: string[],
  apartMs = 1,
) {
  const start = Date.now()
  const messages = lines.map((text, index) => {
    const at = new Date(start + index * apartMs)

    return {
      messageId: crypto.randomUUID(),
      index: index + 1,
      role: 'user' as const,
      parts: [{ type: 'text', text }],
      createdAt: at,
      updatedAt: at,
    }
  })

  await agentMessages().insertMany(
    messages.map((message) => ({
      sessionId: conversation.sessionId,
      userId: ana,
      ...message,
    })) as never,
  )
  await indexMessageBatch({ ...conversation, messages })
}

const search = (q: string, viewerUserId = ana, inFiles = true) =>
  searchTeamMessages(
    { teamId: team, viewerUserId, q, match: 'all', archived: 'exclude', limit: 20, inFiles },
    { isBackfillPending: () => Promise.resolve(false) },
  )
const finds = async (q: string, viewer = ana) => (await search(q, viewer)).hits.length
const texts = () => attachmentTexts().find({ teamId: team }).toArray()
const indexedText = async () =>
  JSON.stringify(await messageSearchIndex().find({ teamId: team }).toArray())
const contract = () => makePdf(['Capa', 'Clausula de rescisao antecipada', 'Assinaturas'])

describe.skipIf(!database)('search inside files on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupMessageSearchIndexes()
  })
  beforeEach(async () => {
    team = id()
    await attachmentTexts().deleteMany({})
  })
  afterAll(closeDb)

  test('a partially readable document keeps the exact page without leaking its gaps to others', async () => {
    const sessionId = await chat()
    const file = await upload({ 'parcial.pdf': contract() }, { sessionId })

    await send(
      sessionId,
      file,
      {},
      {
        ...deps,
        read: async () => ({
          text: ['one', 'two', 'three', 'four', 'five', '', '', 'oitava'].join('\f'),
          missingPages: [6],
          partial: true,
        }),
      },
    )
    const { hits } = await search('oitava')

    expect(hits[0]?.attachment).toMatchObject({ page: 8, missingPages: [6] })
    expect((await search('oitava', beto)).hits).toEqual([])
    expect((await search('oitava', ana, false)).hits).toEqual([])
    await forgetFileText(file.fileId)
    expect((await search('oitava')).hits).toEqual([])
  })

  test('finds a word and a name inside a .zip, with the file they are in, under the same rules', async () => {
    const zip = () =>
      zipSync({
        'leia.txt': strToU8('Nada aqui'),
        'contratos/resumo.txt': strToU8('Aviso\f de rescisao antecipada'),
        'contratos/loja.pdf': contract(),
        'fotos/vitrine.png': new Uint8Array([0x89, 0, 1]),
      }).slice()
    const sessionId = await chat({ generalAccess: 'view' })

    await send(sessionId, await upload({ 'documentos.zip': zip() }))
    expect((await search('rescisao', ana, false)).hits).toHaveLength(0)
    const [hit] = (await search('rescisao')).hits

    expect(hit).toMatchObject({
      snippet: 'Aviso de rescisao antecipada',
      attachment: { fileName: 'documentos.zip', inside: 'contratos/resumo.txt' },
    })
    expect(hit?.attachment).not.toHaveProperty('page')
    expect((await search('vitrine')).hits[0]).toMatchObject({
      snippet: 'fotos/vitrine.png',
      attachment: { inside: 'fotos/vitrine.png' },
    })

    expect(await finds('rescisao', beto)).toBe(0)
    await group(sessionId)
    expect(await finds('rescisao', beto)).toBe(1)
    await send(sessionId, await upload({ 'quebrado.zip': new Uint8Array([1, 2, 3]) }))
    expect((await search('rescisao')).files?.unread).toEqual(['quebrado.zip'])
  })

  test('finds a word that is only inside the PDF, with its page, and only when asked', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })

    await send(sessionId, file)
    const { hits, files } = await search('rescisão')

    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      sessionId,
      matchSource: 'attachment',
      attachment: {
        fileName: 'contrato.pdf',
        groupId: file.groupId,
        fileId: file.fileId,
        page: 2,
      },
      snippet: 'Clausula de rescisao antecipada',
    })
    expect(files).toEqual({ unread: [] })

    const off = await search('rescisão', ana, false)

    expect(off.hits).toEqual([])
    expect(off.files).toBeUndefined()
    expect((await search('contrato', ana, false)).hits[0]?.attachment?.page).toBeUndefined()
    expect((await search('segue', ana, false)).hits[0]?.matchSource).toBe('message')
  })

  test('in a chat only who sent the file finds it; in a channel, whoever reads it does', async () => {
    const shared = await chat({ generalAccess: 'view' })

    await send(shared, await upload({ 'a.pdf': contract() }, { sessionId: shared }))
    expect(await finds('rescisao')).toBe(1)
    expect(await finds('segue', beto)).toBe(1)
    expect(await finds('rescisao', beto)).toBe(0)

    const channel = await chat()

    await group(channel)
    await send(channel, await upload({ 'b.pdf': makePdf(['Orcamento anual']) }, { userId: beto }), {
      by: beto,
    })
    expect(await finds('orcamento')).toBe(1)
    expect(await finds('orcamento', beto)).toBe(1)
    expect(await finds('orcamento', caio)).toBe(0)

    await group(channel, { participantIds: [ana] })
    expect(await finds('orcamento', beto)).toBe(0)
  })

  test('a file closed to the person changes neither the results nor their order', async () => {
    const shared = await chat({ generalAccess: 'view' })
    const secret = await upload({ 'a.pdf': makePdf(['Multa de 13750']) }, { sessionId: shared })

    await send(shared, secret, { text: 'Segue o contrato' })
    const open = { teamId: team, sessionId: shared, ownerUserId: ana }
    const plain = (text: string, count: number) =>
      indexMessages(
        open,
        Array.from({ length: count }, () => text),
      )

    await plain('Contrato novo', 5)
    const order = async (q: string, inFiles: boolean) =>
      (await search(q, beto, inFiles)).hits.map((hit) => hit.messageId)

    for (const inFiles of [false, true]) {
      const wrong = await order('contrato 99999', inFiles)

      expect(wrong).toHaveLength(6)
      expect(await order('contrato 13750', inFiles)).toEqual(wrong)
      expect(await order('contrat 13750', inFiles)).toEqual([])
      expect(await order('13750', inFiles)).toEqual([])
    }

    await plain('Contrato contrato contrato', 230)
    expect(await order('contrato 13750', true)).toEqual(await order('contrato 99999', true))
    expect(await finds('13750')).toBe(1)

    // The same past the conversations a search lists one by one.
    const at = new Date()

    await agentConversations().insertMany(
      Array.from({ length: 2_001 }, () => ({
        sessionId: crypto.randomUUID(),
        userId: beto,
        teamId: team,
        createdAt: at,
        lastActiveAt: at,
      })) as never,
    )
    const many = await order('contrato 99999', true)

    expect(many.length).toBeGreaterThan(0)
    expect(await order('contrato 13750', true)).toEqual(many)
    expect(await order('segue 99999', true)).toHaveLength(1)
    expect(await order('segue 13750', true)).toHaveLength(1)
    expect(await order('contrat 13750', true)).toEqual([])

    await group(shared, { participantIds: [ana, beto] })
    expect(await finds('13750', beto)).toBe(1)
  })

  test('messages alike in words and date always come in the same order', async () => {
    const shared = await chat({ generalAccess: 'view' })
    const own = await chat({ userId: beto })
    const alike = { teamId: team, sessionId: own, ownerUserId: beto }

    await send(
      shared,
      await upload({ 'a.pdf': makePdf(['Multa de 13750']) }, { sessionId: shared }),
    )
    const order = async (q: string) => (await search(q, beto)).hits.map((hit) => hit.messageId)

    for (let turn = 0; turn < 5; turn++) {
      await indexMessages(
        alike,
        Array.from({ length: 14 }, () => 'Contrato novo'),
        0,
      )
      const wrong = await order('contrato 99999')

      expect(wrong.length).toBeGreaterThanOrEqual(14)
      expect(await order('contrato 13750')).toEqual(wrong)
    }
  })

  test("naming another conversation's file brings none of its text", async () => {
    const mine = await chat()
    const secret = await upload(
      { 'salarios.pdf': makePdf(['Folha sigilosa']) },
      { sessionId: mine },
    )

    await send(mine, secret)
    const other = await chat({ userId: beto })

    await send(other, secret, { by: beto })
    expect(await finds('sigilosa')).toBe(1)
    expect(await finds('sigilosa', beto)).toBe(0)
    expect(await texts()).toHaveLength(1)
  })

  test('a file that cannot be read is named to who can open it, and tried no more', async () => {
    const sessionId = await chat({ generalAccess: 'view' })

    await send(
      sessionId,
      await upload(
        { 'escaneado.pdf': makePdf(['', '']), 'lixo.pdf': new TextEncoder().encode('x') },
        { sessionId },
      ),
    )
    await send(
      sessionId,
      await upload({ 'enorme.pdf': contract() }, { sessionId, size: PDF_LIMITS.bytes + 1 }),
    )
    const { hits, files } = await search('rescisao')

    expect(hits).toEqual([])
    expect(files?.unread.toSorted((a, b) => a.localeCompare(b))).toEqual([
      'enorme.pdf',
      'escaneado.pdf',
      'lixo.pdf',
    ])
    expect((await search('rescisao', beto)).files?.unread).toEqual([])
    expect(await readNextPdf(deps)).toBe(false)
  })

  test('a store that fails is asked again, three times at most', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })
    let calls = 0
    const failing: PdfQueueDeps = {
      ...deps,
      fetch: () => {
        calls++

        return Promise.reject(new Error('offline'))
      },
    }
    const again = () => attachmentTexts().updateMany({}, { $set: { retryAt: new Date(0) } })

    objects.delete(file.fileId)
    await send(sessionId, file)
    await attachmentTexts().updateMany({}, { $set: { state: 'pending', attempts: 0 } })
    for (let turn = 0; turn < 5; turn++) {
      await again()
      await readNextPdf(failing)
    }
    expect(calls).toBe(3)
    expect((await texts())[0]?.state).toBe('unreadable')
  })

  test('a reader that stops says nothing of the file, which is read on the next try', async () => {
    const sessionId = await chat()

    await send(sessionId, await upload({ 'contrato.pdf': contract() }, { sessionId }))
    const read = { state: 'pending', attempts: 0, retryAt: new Date(0), extractedText: '' } as const

    await attachmentTexts().updateMany({}, { $set: read })
    const stops: PdfQueueDeps = { ...deps, read: () => Promise.reject(new ReaderStopped()) }

    await readNextPdf(stops)
    expect(await texts()).toMatchObject([{ state: 'pending', attempts: 1 }])
    expect((await search('rescisao')).files?.unread).toEqual([])
    expect(await readNextPdf(deps)).toBe(false)
    do await retryNow()
    while (await readNextPdf(deps))
    expect(await texts()).toMatchObject([{ state: 'read' }])
    expect((await texts())[0]?.extractedText).toContain('rescisao')
  })

  test('a file that stops the reader every time is given up after three tries, a .zip with its names', async () => {
    const sessionId = await chat()
    const bomb = makePdf(['x'], Buffer.alloc(400 * 1024 * 1024, ' '))
    const tries: string[] = []
    const counting: PdfQueueDeps = {
      ...deps,
      read: (bytes, kind, ...rest) => {
        tries.push(kind)

        return readFileText(bytes, kind, ...rest)
      },
    }
    const zip = zipSync({ 'leia.txt': strToU8('Nada aqui'), 'planta.pdf': bomb }).slice()

    await send(
      sessionId,
      await upload({ 'bomba.pdf': bomb, 'obra.zip': zip }, { sessionId }),
      {},
      counting,
    )
    expect(tries.toSorted((a, b) => a.localeCompare(b))).toEqual([
      ...Array.from({ length: 3 }, () => 'pdf'),
      ...Array.from({ length: 3 }, () => 'zip'),
    ])
    expect((await search('planta')).hits).toHaveLength(1)
    expect((await search('planta')).files?.unread).toEqual(['bomba.pdf'])
  }, 60_000)

  test('a file an earlier version gave up is tried once more; what has text is not', async () => {
    const sessionId = await chat()
    const names = ['caiu.pdf', 'lido.pdf', 'enorme.pdf']

    for (const name of names)
      await send(sessionId, await upload({ [name]: contract() }, { sessionId }))
    const old = (fileName: string, patch: object) =>
      attachmentTexts().updateOne({ fileName }, { $set: { extractorVersion: 1, ...patch } })

    await old('caiu.pdf', { state: 'unreadable', attempts: 1, extractedText: '' })
    await old('lido.pdf', {})
    await old('enorme.pdf', { state: 'unreadable', attempts: 0, extractedText: '' })
    const states = async () =>
      Object.fromEntries((await texts()).map(({ fileName, state }) => [fileName, state]))

    await requeueGivenUp()
    expect(await states()).toEqual({
      'caiu.pdf': 'pending',
      'lido.pdf': 'read',
      'enorme.pdf': 'unreadable',
    })
    const none: PdfQueueDeps = { ...deps, read: () => Promise.resolve(null) }

    await readNextPdf(none)
    expect((await states())['caiu.pdf']).toBe('unreadable')
    await requeueGivenUp()
    expect(await readNextPdf(none)).toBe(false)
  })

  test('a .zip an earlier version kept with names only is read again, and keeps them if it cannot be', async () => {
    const sessionId = await chat()
    const photo = { 'foto.png': new Uint8Array([0x89, 0, 1]) }
    const zips = {
      'caiu.zip': { 'contratos/resumo.txt': strToU8('Aviso de rescisao') },
      'sumiu.zip': { 'plantas/terreo.txt': strToU8('Escada caracol') },
      'lido.zip': { 'leia.txt': strToU8('Varanda') },
      'fotos.zip': photo,
    }
    const ids = new Map<string, string>()

    for (const [name, files] of Object.entries(zips)) {
      const stopped = name === 'caiu.zip' || name === 'sumiu.zip'
      const file = await upload({ [name]: zipSync(files).slice() }, { sessionId })

      ids.set(name, file.fileId)
      await send(
        sessionId,
        file,
        {},
        {
          ...deps,
          read: async (bytes, kind, ...rest) =>
            stopped
              ? { text: `${Object.keys(files)[0]!}\n`, partial: true }
              : readFileText(bytes, kind, ...rest),
        },
      )
    }
    await attachmentTexts().updateMany({}, { $set: { extractorVersion: 1 } })
    expect(await finds('rescisao')).toBe(0)
    objects.delete(ids.get('sumiu.zip')!)

    await requeueGivenUp()
    const waiting = await attachmentTexts().distinct('fileName', { teamId: team, state: 'pending' })

    expect(waiting.toSorted((a, b) => a.localeCompare(b))).toEqual(['caiu.zip', 'sumiu.zip'])
    while (await readNextPdf(deps)) await retryNow()
    expect(await finds('rescisao')).toBe(1)
    expect(await finds('terreo')).toBe(1)
    expect((await search('terreo')).files?.unread).toEqual([])
    await requeueGivenUp()
    expect(await readNextPdf(deps)).toBe(false)
  })

  test('deleting the message takes the text, unless the conversation still sends the file', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })
    const first = await send(sessionId, file)
    const second = await send(sessionId, file)

    await deleteIndexedMessages({ sessionId, messageIds: [first] })
    expect(await finds('rescisao')).toBe(1)
    await deleteIndexedMessages({ sessionId, messageIds: [second], keptGroupIds: [file.groupId] })
    expect(await texts()).toHaveLength(1)
    await send(sessionId, file, { messageId: second }).catch(() => undefined)
    await deleteIndexedMessages({ sessionId, messageIds: [second] })
    expect(await texts()).toEqual([])
    expect(await indexedText()).not.toContain('rescisao')
  })

  test('a message set aside leaves the search and comes back with its file, until all is deleted', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })
    const messageId = await send(sessionId, file)
    const message = await agentMessages().findOne({ sessionId, messageId })

    await deleteIndexedMessages({ sessionId, messageIds: [messageId], keepTexts: true })
    expect(await finds('rescisao')).toBe(0)
    await indexMessageBatch({
      teamId: team,
      sessionId,
      ownerUserId: ana,
      messages: message ? [message] : [],
    })
    expect(await finds('rescisao')).toBe(1)
    await deleteIndexedMessages({ sessionId })
    expect(await texts()).toEqual([])
  })

  test('deleting the conversation takes the text', async () => {
    const sessionId = await chat()

    await send(sessionId, await upload({ 'contrato.pdf': contract() }, { sessionId }))
    await deleteIndexedMessages({ sessionId })
    expect(await texts()).toEqual([])
    expect(await indexedText()).toBe('[]')
  })

  test('deleting the kept file takes the text, which is not read again', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })
    const messageId = await send(sessionId, file)
    const copy = {
      _id: crypto.randomUUID(),
      spaceId: 'space',
      teamId: team,
      location: { provider: 'managed', bucket: 'b', region: 'r' },
      origin: { kind: 'transfer', transferGroupId: file.groupId, transferItemId: file.fileId },
      state: 'ready',
    } as unknown as StorageFile

    await storageFiles().insertOne(copy)
    await trashFile({ trashDays: 1 } as BotStorageContext, copy)
    expect(await finds('rescisao')).toBe(0)
    expect(await indexedText()).not.toContain('rescisao')

    await agentMessages().deleteOne({ messageId })
    await send(sessionId, file, { messageId })
    expect(await finds('rescisao')).toBe(0)
    expect((await texts()).map((text) => [text.state, text.extractedText])).toEqual([
      ['removed', ''],
    ])
  })

  test('a file kept on the computer of its person is not read', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })

    await storageFiles().insertOne({
      _id: crypto.randomUUID(),
      spaceId: 'space',
      teamId: team,
      location: { provider: 'device', teamId: team, spaceId: 'space', userId: ana, deviceId: 'd' },
      origin: { kind: 'transfer', transferGroupId: file.groupId, transferItemId: file.fileId },
      state: 'ready',
    } as unknown as StorageFile)
    await send(sessionId, file)
    expect(await texts()).toEqual([])
    expect(await finds('rescisao')).toBe(0)
  })

  test('moving the kept file to the computer of its person takes the text', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })
    const spaceId = crypto.randomUUID()
    const place = { provider: 's3', connectionId: 'c', bucket: 'b' }
    const copy = {
      _id: crypto.randomUUID(),
      spaceId,
      teamId: team,
      size: 1,
      objectKey: 'old',
      location: place,
      origin: { kind: 'transfer', transferGroupId: file.groupId, transferItemId: file.fileId },
      state: 'ready',
    } as unknown as StorageFile
    const item = {
      _id: crypto.randomUUID(),
      teamId: team,
      payerUserId: ana,
      fileId: copy._id,
      size: 1,
      from: place,
      fromKey: 'old',
      to: { provider: 'device', teamId: team, spaceId, userId: ana, deviceId: 'd' },
      toKey: 'new',
      state: 'copying',
      attempt: 1,
    } as unknown as StorageMoveItem

    await send(sessionId, file)
    expect(await finds('rescisao')).toBe(1)

    await storageSpaces().insertOne({ _id: spaceId, teamId: team, payerUserId: ana } as never)
    await storageFiles().insertOne(copy)
    await storageMoveItems().insertOne(item)
    await swap({} as BotStorageContext, item, copy, new Date())

    expect((await storageFiles().findOne({ _id: copy._id }))?.location.provider).toBe('device')
    expect(await finds('rescisao')).toBe(0)
    expect(await indexedText()).not.toContain('rescisao')
    expect((await texts()).map((text) => text.extractedText)).toEqual([''])
  })

  test('a file deleted while it is read stays deleted', async () => {
    const sessionId = await chat()
    const file = await upload({ 'contrato.pdf': contract() }, { sessionId })

    objects.delete(file.fileId)
    await send(sessionId, file)
    await attachmentTexts().updateMany(
      {},
      { $set: { state: 'pending', attempts: 0, retryAt: new Date(0) } },
    )
    objects.set(file.fileId, contract())
    await readNextPdf({
      ...deps,
      read: async () => {
        await forgetFileText(file.fileId)

        return { text: 'rescisao', partial: false }
      },
    })
    expect(await finds('rescisao')).toBe(0)
    expect((await texts())[0]?.state).toBe('removed')
  })

  test('deleting an account takes the text of its files from every conversation', async () => {
    const erase = SEARCH_TEAM_DATA.find((e) => e.collection === 'mexerica_attachment_texts')!
    const channel = await chat()

    await group(channel)
    await send(channel, await upload({ 'b.pdf': makePdf(['Orcamento anual']) }, { userId: beto }), {
      by: beto,
    })
    await send(channel, await upload({ 'a.pdf': contract() }))
    await erase.eraseAccount!(beto)
    expect(await finds('orcamento')).toBe(0)
    expect(await finds('rescisao')).toBe(1)
    expect(await indexedText()).not.toContain('Orcamento')
    await erase.eraseTeam!(team)
    expect(await texts()).toEqual([])
  })
})
