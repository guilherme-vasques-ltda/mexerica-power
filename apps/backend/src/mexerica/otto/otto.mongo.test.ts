import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { isAlwaysAskTool } from '@/lib/claude-code-preview/unattended-permission'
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
import { ottoConnections } from './store'
import { OTTO_APPROVED_TOOLS, ottoHandlers, ottoToolModule, ottoToolModuleFor } from './tools'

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
    chatTurn: async () => false,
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

/** The tools as a Bot on a runtime that does not ask gets them, with Full Access on: the card asks. */
const approving = (
  asked: Record<string, unknown>[],
  answer: () => 'approved' | 'denied',
  turnOrigin = 'user',
) =>
  ottoToolModule(toolDeps(), {
    bypass: () => Promise.resolve(true),
    publish: (_ctx, frame) => {
      if (frame.type === 'tool-input-available') asked.push(frame.input as Record<string, unknown>)

      return Promise.resolve()
    },
    register: (wait) => Promise.resolve({ ...wait, waitId: wait.waitId ?? 'w', createdAt: 1 }),
    await: () =>
      Promise.resolve({
        status: 'decided' as const,
        decision: { payload: { decision: answer() }, resolvedAt: 2 },
      }),
    timeoutMs: 1_000,
    ownerBotChat: () => Promise.resolve(false),
  }).handlers({ ...ctx('turn-1'), turnOrigin, agentRuntime: 'opencode' } as PreviewToolContext)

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

  test('publishing waits for the person’s yes on the card, for the whole post as it is', async () => {
    await connectedWithBot()
    const id = otto.addDraft('Texto final')
    const proposal = { postId: id, account: 'Otto', network: 'x', items: ['Texto final'] }
    const asked: Record<string, unknown>[] = []
    let answer: 'approved' | 'denied' = 'denied'
    const publish = (turnOrigin = 'user') =>
      approving(asked, () => answer, turnOrigin).otto_publish_now!(proposal)

    const denied = await publish()

    expect(denied.isError).toBe(true)
    expect(asked).toEqual([proposal])
    expect(otto.tools()).not.toContain('list_drafts')
    expect(otto.tools()).not.toContain('publish_post')
    answer = 'approved'
    const unattended = await publish('trigger')

    expect(unattended.isError).toBe(true)
    expect(asked).toHaveLength(1)
    otto.posts.get(id)!.items = [{ text: 'Texto trocado' }]
    const changed = await publish()

    expect(JSON.stringify(changed)).toContain('otto_proposal_changed')
    expect(otto.tools()).not.toContain('publish_post')
    for (const wrong of [
      { ...proposal, items: ['Texto trocado'], network: 'threads' },
      { ...proposal, items: ['Texto trocado'], account: 'Outra' },
      { ...proposal, items: ['Texto trocado'], linkedinPage: '123456' },
    ]) {
      const refused = await ottoHandlers(ctx('turn-2'), toolDeps()).otto_publish_now!(wrong)

      expect(JSON.stringify(refused)).toContain('otto_proposal_changed')
    }
    const withImage = otto.addDraft('Com foto')

    ;(otto.posts.get(withImage) as unknown as { images: unknown[] }).images = [{ id: 'm1' }]
    const imaged = data(await tools().otto_drafts({})).drafts.find(
      (d: { postId: string }) => d.postId === withImage,
    )

    expect(imaged).toMatchObject({ items: ['Com foto'], images: 1, linkedinPage: null })
    const inOtto = await approving(asked, () => answer).otto_publish_now!({
      ...proposal,
      postId: withImage,
      items: ['Com foto'],
    })

    expect(JSON.stringify(inOtto)).toContain('otto_open_in_otto')
    expect(JSON.stringify(inOtto)).toContain('https://otto.doti.gg')
    expect(otto.tools()).not.toContain('publish_post')
    const done = await approving(asked, () => answer).otto_publish_now!({
      ...proposal,
      items: ['Texto trocado'],
    })

    expect(done.isError).toBeFalsy()
    expect(data(done).published.published).toBe(true)
    expect(otto.tools().filter((t) => t === 'publish_post')).toHaveLength(1)
    const again = await approving(asked, () => answer).otto_publish_now!({
      ...proposal,
      items: ['Texto trocado'],
    })

    expect(JSON.stringify(again)).toContain('otto_not_a_draft')
    expect(otto.tools().filter((t) => t === 'publish_post')).toHaveLength(1)
  })

  test('publishing and scheduling always ask, whatever runtime and Full Access', () => {
    expect(OTTO_APPROVED_TOOLS.every((name) => isAlwaysAskTool(name))).toBe(true)
  })

  test('scheduling asks on the card with the time; unscheduling keeps the text', async () => {
    await connectedWithBot()
    const id = otto.addDraft('Post da segunda')
    const asked: Record<string, unknown>[] = []
    const proposal = {
      postId: id,
      account: 'Otto',
      network: 'x',
      items: ['Post da segunda'],
      at: '2026-12-21T18:00',
    }
    const refused = await approving(asked, () => 'denied').otto_schedule!(proposal)

    expect(refused.isError).toBe(true)
    expect(asked).toEqual([proposal])
    expect(otto.tools()).not.toContain('schedule_posts')
    const done = await approving(asked, () => 'approved').otto_schedule!(proposal)

    expect(done.isError).toBeFalsy()
    expect(otto.posts.get(id)!.status).toBe('scheduled')
    expect(otto.calls.find((c) => c.tool === 'schedule_posts')!.args).toEqual({
      postId: id,
      at: '2026-12-21T18:00',
    })
    const calendar = data(await tools('turn-3').otto_calendar({}))

    expect(calendar.posts.map((p: { postId: string }) => p.postId)).toEqual([id])
    const withImage = otto.addDraft('Agenda com foto')

    ;(otto.posts.get(withImage) as unknown as { media: unknown[] }).media = [{ id: 'm2' }]
    const inOtto = await approving(asked, () => 'approved').otto_schedule!({
      ...proposal,
      postId: withImage,
      items: ['Agenda com foto'],
    })

    expect(JSON.stringify(inOtto)).toContain('otto_open_in_otto')
    expect(otto.posts.get(withImage)!.status).toBe('draft')
    expect(otto.calls.filter((c) => c.tool === 'schedule_posts')).toHaveLength(1)
    await tools('turn-4').otto_unschedule({ postIds: [id] })
    expect(otto.posts.get(id)!.status).toBe('draft')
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
