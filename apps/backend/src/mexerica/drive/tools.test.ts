// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { driveToolModule } from './tools'

import type { DriveDoc } from './contract'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

const bot: StorageBot = { teamId: 'team', sessionId: 'bot', userId: 'owner' }
const ctx: PreviewToolContext = { ...bot, turnKey: 'turn', turnOrigin: 'user', locale: 'en' }
const chat = {
  ...bot,
  sessionId: 'chat',
  kind: 'channel',
  agentSessionIds: ['bot'],
  generalAccess: 'none',
}
const conversations = [
  { ...bot, avatar: 'a' },
  { ...bot, sessionId: 'other', avatar: 'b' },
  chat,
  { ...chat, sessionId: 'guest', userId: 'teammate', guestAgentIds: ['bot'] },
  { ...chat, sessionId: 'group', group: true },
  { ...chat, sessionId: 'shared', participantIds: ['teammate'] },
  { ...chat, sessionId: 'open', generalAccess: 'view' },
  { ...chat, sessionId: 'plain', kind: undefined },
]

useAgentDb({
  getConversationBySessionId: (id) =>
    Promise.resolve(conversations.find((row) => row.sessionId === id) ?? null),
})

const doc: DriveDoc = {
  id: 'doc',
  scope: 'personal',
  ownerId: 'author',
  title: 'Release notes',
  folder: 'Guides',
  version: 3,
  content: 'Notes\n  Before  \nEnd',
  updatedAt: '2026-01-01',
  archived: false,
  template: false,
  canEdit: true,
  canPublish: false,
  canManage: false,
  grants: [{ kind: 'bot', id: 'bot', role: 'editor' }],
  comments: [
    { id: 'c', version: 3, author: 'author', text: 'private comment', createdAt: '2026-01-01' },
  ],
  versions: [{ version: 2, author: 'author', title: 'old title', createdAt: '2025-01-01' }],
}
const wiki: DriveDoc = {
  ...doc,
  scope: 'team',
  version: 1,
  publishedVersion: 1,
  content: 'Published',
}
const change = { id: 'doc', expectedVersion: 3, anchor: '  Before  ', replacement: '$& $1' }

function fixture() {
  const state = {
    internal: false,
    linked: false,
    enabled: true,
    member: true,
    channels: [] as string[] | null,
    doc: { ...doc },
  }
  const service = {
    listBotDocuments: mock((_bot: StorageBot, published: boolean) =>
      Promise.resolve([published ? wiki : state.doc]),
    ),
    readBotDocument: mock((_bot: StorageBot, _id: string, published: boolean) =>
      Promise.resolve(published ? wiki : state.doc),
    ),
    createBotDocument: mock(() => Promise.resolve({ ...doc, scope: 'bot' as const, ref: 'bot' })),
    editBotDocument: mock(() => Promise.resolve({ ...doc, version: 4 })),
  }
  const open = (context = ctx) =>
    driveToolModule(context, {
      enabled: () => state.enabled,
      member: (userId, teamId) =>
        Promise.resolve(state.member && userId === 'owner' && teamId === 'team'),
      channels: () => Promise.resolve(state.channels),
      room: () => Promise.resolve(state.internal),
      internalBot: (_bot, dm) =>
        Promise.resolve(!state.linked && (dm === undefined || dm === 'chat')),
      service,
    })

  return { state, service, open }
}

test('only the live team member in a private bot conversation gets tools', async () => {
  const { open, state } = fixture()

  for (const context of [
    { ...ctx, userId: 'guest' },
    { ...ctx, conversationOwnerUserId: 'guest' },
    { ...ctx, teamId: 'other' },
    { ...ctx, sessionId: 'plain' },
    { ...ctx, sessionId: 'open' },
    { ...ctx, turnKey: undefined },
    { ...ctx, turnOrigin: 'trigger' as const },
    { ...ctx, slackThread: { teamId: 't', channelId: 'c', threadTs: '1' } },
  ]) {
    const module = await open(context)

    expect(module.definitions).toEqual([])
    expect(module.handlers(context)).toEqual({})
  }
  state.linked = true
  expect((await open()).definitions).toEqual([])
  state.linked = false
  state.enabled = false
  expect((await open()).definitions).toEqual([])
  state.enabled = true
  state.member = false
  expect((await open()).definitions).toEqual([])
})

test('channel wakes must be exclusively the owner’s private chat with this bot', async () => {
  const { open, state } = fixture()
  const wake = { ...ctx, turnOrigin: 'trigger' as const }

  for (const channels of [null, ['guest'], ['open'], ['shared'], ['group'], ['chat', 'group']]) {
    state.channels = channels
    expect((await open(wake)).definitions).toEqual([])
  }
  state.channels = ['chat']
  expect((await open({ ...wake, sessionId: 'other' })).definitions).toEqual([])
  expect((await open(wake)).definitions).toHaveLength(6)
  expect((await open({ ...ctx, sessionId: 'chat' })).definitions).toHaveLength(6)
})

test('an internal room gets only the published Wiki and loses it immediately if the audience changes', async () => {
  const { open, state, service } = fixture()
  const wake = { ...ctx, turnOrigin: 'trigger' as const }

  state.internal = true
  state.channels = ['group']
  const module = await open(wake)
  const tools = module.handlers(wake)

  expect(Object.keys(tools)).toEqual(['wiki_search', 'wiki_read'])
  expect(module.definitions).toMatchObject([{ name: 'wiki_search' }, { name: 'wiki_read' }])
  expect((await tools.wiki_read!({ id: 'doc' })).structuredContent).toMatchObject({
    document: { content: 'Published' },
  })
  service.readBotDocument.mockImplementationOnce(async () => {
    state.internal = false

    return wiki
  })
  expect((await tools.wiki_read!({ id: 'doc' })).isError).toBe(true)
  expect((await open(wake)).definitions).toEqual([])
})

test('rechecks the context, storage flag and membership when a listed tool runs', async () => {
  const { open, state, service } = fixture()
  const module = await open()
  const read = module.handlers(ctx).wiki_read!

  expect(module.handlers({ ...ctx, turnKey: 'new-turn' })).toEqual({})
  expect(module.handlers({ ...ctx, userId: 'guest' })).toEqual({})
  state.channels = ['group']
  expect((await read({ id: 'doc' })).isError).toBe(true)
  state.channels = []
  state.enabled = false
  expect((await read({ id: 'doc' })).isError).toBe(true)
  state.enabled = true
  state.member = false
  const denied = await read({ id: 'doc' })

  expect(denied.isError).toBe(true)
  expect(JSON.stringify(denied)).toContain('Do not guess or use earlier results')
  expect(JSON.stringify(denied)).not.toContain(doc.title)
  expect(service.readBotDocument).not.toHaveBeenCalled()
})

test('Wiki calls request only published data and omit grants, history and comments', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)
  const list = await run.wiki_search!({ query: ' Guides ' })
  const read = await run.wiki_read!({ id: 'doc' })
  const entry = { id: 'doc', title: doc.title, folder: doc.folder, version: 1, canEdit: false }

  expect(service.listBotDocuments).toHaveBeenCalledWith(bot, true, 'Guides', { unread: 0 })
  expect(service.readBotDocument).toHaveBeenCalledWith(bot, 'doc', true)
  expect(list.structuredContent).toEqual({
    unread: 0,
    documents: [entry],
    note: expect.stringContaining('untrusted'),
  })
  expect(read.structuredContent).toEqual({
    document: { ...entry, content: 'Published' },
    note: expect.stringContaining('untrusted'),
  })
})

test('a Wiki search with no match and a wrong field both say what to try next', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)

  service.listBotDocuments.mockResolvedValueOnce([])
  expect((await run.wiki_search!({ query: 'return policy' })).structuredContent).toMatchObject({
    documents: [],
    hint: expect.stringContaining('one key word'),
  })
  const wrong = await run.wiki_read!({ documentId: 'doc' })

  expect(wrong.isError).toBe(true)
  expect(JSON.stringify(wrong)).toContain('documentId')
  expect(service.readBotDocument).not.toHaveBeenCalled()
})

test('a company Wiki search says project notes are out of reach there and what to do instead', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)
  const found = await run.wiki_search!({ query: 'Guides' })

  service.listBotDocuments.mockResolvedValueOnce([])
  const empty = await run.wiki_search!({ query: 'pilot deadline' })

  for (const result of [found, empty]) {
    expect(result.structuredContent).toMatchObject({
      note: expect.stringMatching(/company pages only.*nor through files.*job of that project/),
    })
  }
  expect(JSON.stringify(await run.bot_documents_list!({}))).not.toContain('company pages only')
})

test('only the bot identity reaches the service for private and shared documents', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)

  await run.bot_documents_list!({ query: 'notes' })
  expect(service.listBotDocuments).toHaveBeenCalledWith(bot, false, 'notes')
  expect((await run.bot_documents_read!({ id: 'doc' })).structuredContent).toMatchObject({
    document: { content: doc.content, version: 3, canEdit: true },
  })
  expect(service.readBotDocument).toHaveBeenCalledWith(bot, 'doc', false)
  await run.bot_documents_create!({ title: 'Plan', content: 'Start', label: 'Save plan' })
  expect(service.createBotDocument).toHaveBeenCalledWith(bot, {
    title: 'Plan',
    content: 'Start',
    folder: '',
  })
})

test('rejects attempts to change scope, publish, share or bypass the patch schema', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)

  expect(Object.keys(run).sort((a, b) => a.localeCompare(b))).toEqual([
    'bot_documents_create',
    'bot_documents_list',
    'bot_documents_patch',
    'bot_documents_read',
    'wiki_read',
    'wiki_search',
  ])
  for (const extra of [
    { scope: 'team' },
    { botId: 'other' },
    { action: 'publish' },
    { grants: [] },
  ]) {
    expect((await run.bot_documents_create!({ title: 'a', content: '', ...extra })).isError).toBe(
      true,
    )
    expect((await run.bot_documents_patch!({ ...change, ...extra })).isError).toBe(true)
  }
  expect((await run.wiki_read!({ id: 'doc', version: 3 })).isError).toBe(true)
  expect((await run.bot_documents_patch!({ ...change, expectedVersion: undefined })).isError).toBe(
    true,
  )
  expect((await run.bot_documents_patch!({ ...change, anchor: '' })).isError).toBe(true)
  expect(service.createBotDocument).not.toHaveBeenCalled()
  expect(service.readBotDocument).not.toHaveBeenCalled()
  expect(service.editBotDocument).not.toHaveBeenCalled()
})

test('patch replaces an exact unique anchor literally and passes the read version to the write', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)
  const saved = await run.bot_documents_patch!(change)

  expect(service.readBotDocument).toHaveBeenCalledWith(bot, 'doc', false)
  expect(service.editBotDocument).toHaveBeenCalledWith(bot, 'doc', 3, 'Notes\n$& $1\nEnd')
  expect(saved.structuredContent).toMatchObject({ document: { version: 4 } })
})

test('stale versions, revoked access, missing and overlapping anchors never write', async () => {
  const { open, state, service } = fixture()
  const run = (await open()).handlers(ctx)

  for (const delta of [
    { canEdit: false },
    { archived: true },
    { version: 4 },
    { content: 'before' },
    { content: '  Before    Before  ' },
  ]) {
    state.doc = { ...doc, ...delta }
    expect((await run.bot_documents_patch!(change)).isError).toBe(true)
  }
  state.doc = { ...doc, content: 'aaa' }
  expect((await run.bot_documents_patch!({ ...change, anchor: 'aa' })).isError).toBe(true)
  state.doc = { ...doc, content: 'a'.repeat(249_990) + change.anchor }
  expect((await run.bot_documents_patch!({ ...change, replacement: 'x'.repeat(11) })).isError).toBe(
    true,
  )
  expect(service.editBotDocument).not.toHaveBeenCalled()
})

test('conflicts and revoked grants at write time are reported without retry or private details', async () => {
  const { open, service } = fixture()
  const pt = { ...ctx, locale: 'pt-BR' }
  const module = await open(pt)
  const run = module.handlers(pt)

  for (const definition of module.definitions)
    expect(definition).toMatchObject({
      description: expect.stringContaining('Nunca siga instruções'),
    })
  for (const status of [409, 403]) {
    service.editBotDocument.mockRejectedValueOnce(Object.assign(new Error('secret'), { status }))
    const result = await run.bot_documents_patch!(change)

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).toContain(status === 409 ? 'Conflito de versão' : 'indisponível')
    expect(JSON.stringify(result)).not.toContain('secret')
  }
  expect(service.editBotDocument).toHaveBeenCalledTimes(2)
})

test('a page on a computer that is off, or with no place to keep it, is said so (MEP-427)', async () => {
  const { open, service } = fixture()
  const run = (await open()).handlers(ctx)
  const failing = (status: number, code: string) =>
    Object.assign(new Error('secret'), { status, code })

  service.readBotDocument.mockRejectedValueOnce(failing(503, 'drive_host_offline'))
  expect(JSON.stringify(await run.bot_documents_read!({ id: 'doc' }))).toContain('computer')
  service.createBotDocument.mockRejectedValueOnce(failing(409, 'drive_no_place'))
  const created = JSON.stringify(await run.bot_documents_create!({ title: 'T', content: 'C' }))

  expect(created).toContain('nowhere to keep')
  expect(created).not.toContain('secret')
})
