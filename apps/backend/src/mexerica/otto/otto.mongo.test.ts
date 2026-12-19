import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import {
  connectAccount,
  disconnectAccount,
  eraseWhere,
  listAccounts,
  refreshAccount,
  renameAccount,
  setAccountBot,
} from './connections'
import { fakeOtto } from './otto.fixture'
import { createOttoRoutes } from './routes'
import { ottoConfirmations, ottoConnections } from './store'
import { ottoHandlers, ottoToolModuleFor } from './tools'

import type { Owner } from './connections'
import type { OttoToolDeps } from './tools'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const KEY = 'otk_test_ana_0000000000'
const KEY2 = 'otk_test_loja_000000000'
const BOT = 'bot-session-otto'
const owner = (): Owner => ({ teamId, userId, membership: 0 })

let otto: ReturnType<typeof fakeOtto>
const deps = () => ({ fetch: otto.fetch })

const direct = { sessionId: BOT, userId, teamId, avatar: '05-rembrandt' }
const ctx = (turnKey: string) =>
  ({
    userId,
    teamId,
    sessionId: BOT,
    turnKey,
    turnOrigin: 'user',
    locale: 'pt-BR',
  }) as PreviewToolContext
const toolDeps = (conversation: object = direct, humanTurn = true): OttoToolDeps => ({
  enabled: () => true,
  direct: {
    conversation: async () => conversation as never,
    humanTurn: async () => humanTurn,
    member: async () => true,
  },
  membership: async () => 0,
  otto: deps(),
  now: Date.now,
})
const tools = (turnKey = 'turn-1', conversation?: object) =>
  ottoHandlers(ctx(turnKey), toolDeps(conversation))
const data = (result: { structuredContent?: unknown }) =>
  result.structuredContent as Record<string, any>

async function connectedWithBot() {
  const account = await connectAccount(owner(), { key: KEY }, deps())

  await setAccountBot(owner(), account.id, BOT, true)

  return account
}

// Real Mongo, never the default database; Otto is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Otto on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    process.env.MEXERICA_OTTO_ENCRYPTION_KEY = '11'.repeat(32)
    await connectDb()
  })

  afterAll(async () => {
    await eraseWhere({ teamId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  beforeEach(async () => {
    otto = fakeOtto({ keys: { [KEY]: 'acct-ana', [KEY2]: 'acct-loja' } })
    await eraseWhere({ teamId })
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertOne({ ...direct, title: 'Redatora' } as never)
  })

  test('connecting checks the key with Otto and keeps it sealed, never in clear', async () => {
    const account = await connectAccount(owner(), { key: KEY }, deps())

    expect(account).toMatchObject({
      name: 'Otto',
      status: 'active',
      accountName: 'Ana Souza',
      canPublish: true,
      botIds: [],
    })
    expect(account.pages).toEqual([{ id: '123456', name: 'Loja Exemplo' }])
    const stored = JSON.stringify(await ottoConnections().findOne({ teamId }))

    expect(stored).not.toContain(KEY)
    expect(JSON.stringify(account)).not.toContain(KEY)
    await expect(connectAccount(owner(), { key: KEY }, deps())).rejects.toMatchObject({
      code: 'otto_account_exists',
    })
    await expect(
      connectAccount(owner(), { key: 'otk_wrong_key_000000000' }, deps()),
    ).rejects.toMatchObject({ code: 'otto_key_invalid' })
    await expect(connectAccount(owner(), { key: 'curta' }, deps())).rejects.toMatchObject({
      code: 'otto_key_invalid',
    })
    const second = await connectAccount(owner(), { key: KEY2 }, deps())

    expect(second.name).toBe('Otto 2')
    expect((await renameAccount(owner(), second.id, 'Loja')).name).toBe('Loja')
    expect((await listAccounts(owner())).map((a) => a.name)).toEqual(['Otto', 'Loja'])
    expect(await listAccounts({ teamId, userId: otherId, membership: 0 })).toEqual([])
  })

  test('a Bot is allowed one by one, and only the person’s own live Bot', async () => {
    const account = await connectAccount(owner(), { key: KEY }, deps())

    expect((await setAccountBot(owner(), account.id, BOT, true)).botIds).toEqual([BOT])
    await expect(setAccountBot(owner(), account.id, 'someone-else', true)).rejects.toMatchObject({
      code: 'otto_bot_invalid',
    })
    await expect(
      setAccountBot({ teamId, userId: otherId, membership: 0 }, account.id, BOT, true),
    ).rejects.toMatchObject({ code: 'otto_bot_invalid' })
    expect((await setAccountBot(owner(), account.id, BOT, false)).botIds).toEqual([])
  })

  test('a key Otto stops accepting asks to reconnect; disconnecting forgets it', async () => {
    const account = await connectAccount(owner(), { key: KEY }, deps())

    otto = fakeOtto({ keys: {} })
    expect((await refreshAccount(owner(), account.id, deps())).status).toBe('reconnect')
    await disconnectAccount(owner(), account.id)
    expect(await ottoConnections().countDocuments({ teamId })).toBe(0)
  })

  test('the tools run only in the person’s direct chat, for an allowed Bot', async () => {
    await expect(
      ottoToolModuleFor(ctx('t'), toolDeps()).then((m) => m.definitions.length),
    ).resolves.toBe(0)
    const account = await connectAccount(owner(), { key: KEY }, deps())

    expect((await ottoToolModuleFor(ctx('t'), toolDeps())).definitions).toHaveLength(11)
    const none = await tools().otto_accounts({})

    expect(none.isError).toBe(true)
    expect(JSON.stringify(none)).toContain('Connectors → Otto')
    await setAccountBot(owner(), account.id, BOT, true)
    const ok = await tools().otto_accounts({})

    expect(ok.isError).toBeFalsy()
    expect(data(ok).accounts[0]).toMatchObject({ name: 'Otto', canPublish: true })
    expect(data(ok).guide).toContain('Per network')
    for (const group of [
      { ...direct, group: true },
      { ...direct, participantIds: [userId, otherId] },
      { ...direct, external: 'slack' },
    ]) {
      const refused = await tools('turn-1', group).otto_accounts({})

      expect(refused.isError).toBe(true)
    }
    const automation = await ottoHandlers(ctx('turn-1'), toolDeps(direct, false)).otto_accounts({})

    expect(automation.isError).toBe(true)
  })

  test('create, edit, list and delete drafts; a published post is never deleted', async () => {
    await connectedWithBot()
    const created = data(
      await tools().otto_create_post({
        idea: 'Organizar a semana',
        network: 'threads',
        format: 'thread',
      }),
    )

    expect(created.post.items[0]).toContain('Organizar a semana')
    expect(otto.calls.find((c) => c.tool === 'create_post')!.args).toMatchObject({
      network: 'threads',
      format: 'single',
    })
    const id = created.post.postId as string
    const edited = data(await tools().otto_edit_post({ postId: id, instruction: 'mais curto' }))

    expect(edited.post.items[0]).toContain('mais curto')
    expect(data(await tools().otto_drafts({})).drafts).toHaveLength(1)
    const published = otto.addDraft('Já publicado', 'published')
    const refused = await tools().otto_delete_draft({ postId: published })

    expect(refused.isError).toBe(true)
    expect(otto.tools()).not.toContain('delete_post')
    expect(data(await tools().otto_delete_draft({ postId: id })).deleted).toBe(id)
    expect(otto.posts.has(id)).toBe(false)
  })

  test('publishing waits for the person’s yes in a new message, for the same text', async () => {
    await connectedWithBot()
    const id = otto.addDraft('Texto final')
    const first = data(await tools('turn-1').otto_publish_now({ postId: id }))

    expect(first.needsConfirmation).toBe(true)
    expect(first.post.items).toEqual(['Texto final'])
    expect(otto.tools()).not.toContain('publish_post')
    const sameTurn = data(
      await tools('turn-1').otto_publish_now({ postId: id, confirmation: first.confirmation }),
    )

    expect(sameTurn.needsConfirmation).toBe(true)
    expect(otto.tools()).not.toContain('publish_post')
    const again = data(await tools('turn-1').otto_publish_now({ postId: id }))

    otto.posts.get(id)!.items = [{ text: 'Texto trocado' }]
    const changed = data(
      await tools('turn-2').otto_publish_now({ postId: id, confirmation: again.confirmation }),
    )

    expect(changed.needsConfirmation).toBe(true)
    expect(changed.post.items).toEqual(['Texto trocado'])
    expect(otto.tools()).not.toContain('publish_post')
    const done = await tools('turn-3').otto_publish_now({
      postId: id,
      confirmation: changed.confirmation,
    })

    expect(done.isError).toBeFalsy()
    expect(data(done).published.published).toBe(true)
    expect(otto.tools().filter((t) => t === 'publish_post')).toHaveLength(1)
    const reused = await tools('turn-4').otto_publish_now({
      postId: id,
      confirmation: changed.confirmation,
    })

    expect(reused.isError).toBe(true)
    expect(otto.tools().filter((t) => t === 'publish_post')).toHaveLength(1)
  })

  test('scheduling is two steps and bound to the time shown; unscheduling keeps the text', async () => {
    await connectedWithBot()
    const id = otto.addDraft('Post da segunda')
    const first = data(await tools('turn-1').otto_schedule({ postId: id, at: '2026-12-21T09:00' }))
    const otherTime = data(
      await tools('turn-2').otto_schedule({
        postId: id,
        at: '2026-12-21T18:00',
        confirmation: first.confirmation,
      }),
    )

    expect(otherTime.needsConfirmation).toBe(true)
    expect(otto.tools()).not.toContain('schedule_posts')
    const done = await tools('turn-3').otto_schedule({
      postId: id,
      at: '2026-12-21T18:00',
      confirmation: otherTime.confirmation,
    })

    expect(done.isError).toBeFalsy()
    expect(otto.posts.get(id)!.status).toBe('scheduled')
    const calendar = data(await tools('turn-3').otto_calendar({}))

    expect(calendar.posts.map((p: { postId: string }) => p.postId)).toEqual([id])
    await tools('turn-4').otto_unschedule({ postIds: [id] })
    expect(otto.posts.get(id)!.status).toBe('draft')
    expect(await ottoConfirmations().countDocuments({ teamId })).toBe(1)
  })

  test('the routes are the person’s own, in the app only', async () => {
    const app = new Hono<any>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('userId', userId)
      c.set('sessionId', c.req.header('x-session') ?? '')
      if (c.req.header('x-cli')) c.set('cliToken', true)
      await next()
    })
    app.route('/otto', createOttoRoutes(deps()))
    const call = (
      method: string,
      path: string,
      body?: object,
      headers: Record<string, string> = { 'x-session': 's1' },
    ) =>
      app.request(`/otto${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })

    expect((await call('GET', '/', undefined, { 'x-cli': '1', 'x-session': 's1' })).status).toBe(
      403,
    )
    expect((await call('GET', '/', undefined, {})).status).toBe(403)
  })
})
