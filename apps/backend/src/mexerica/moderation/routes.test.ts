import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'

import { issueBody } from '../support-tickets/issue'

import { assertChatInvitation, assertDirectChannelContact, directPeer } from './blocks'
import { createModerationRoutes } from './routes'
import { validateTarget } from './targets'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/lib/identity/request-variables'

const teamId = 'team'
const me = 'member-a'
const peer = 'member-b'
const chat = {
  kind: 'channel',
  sessionId: 'chat',
  userId: peer,
  participantIds: [me],
  teamId,
} as AgentConversation
const base = '/mexerica-moderation'
const direct = `${base}/direct/chat`
const time = new Date('2026-01-01')
const reportId = new ObjectId()
const member = { kind: 'member' as const, memberId: peer }
const message = { kind: 'message' as const, conversationId: 'chat', messageId: 'message' }
const page = { kind: 'page' as const, url: 'https://sample.mexerica.page/' }

const targetDeps = (
  stored: Partial<AgentMessage> = {},
  channel: AgentConversation | null = chat,
) => ({
  readConversation: async () => channel,
  readMessage: async () => ({
    sessionId: chat.sessionId,
    userId: chat.userId,
    messageId: message.messageId,
      index: 0,
      createdAt: time,
      updatedAt: time,
    role: 'user' as const,
    parts: [
      { type: 'reasoning', text: 'Private reasoning' },
      { type: 'file', url: 'https://example.test/' },
      { type: 'text', text: 'Test text from sender' },
    ],
    ...stored,
    _id: reportId,
  }),
  readMember: async (id: string, team: string) =>
    id === peer && team === teamId ? ({} as never) : null,
  readPage: async (url: string) => url === page.url,
})

type Overrides = NonNullable<Parameters<typeof createModerationRoutes>[1]>

function setup(overrides: Overrides = {}, signedIn = true) {
  const saved: unknown[] = []
  const issues: ReturnType<typeof issueBody>[] = []
  const root = new Hono<{ Variables: AuthVariables }>()
  let blocked = false

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', me)
    c.set('sessionId', 'signed-in')
    if (!signedIn) c.set('cliToken', { id: 'token', kind: 'agent' } as never)
    await next()
  })
  root.route(
    '/',
    createModerationRoutes(async () => teamId, {
      enabled: () => true,
      reports: () => true,
      pages: () => true,
      validateTarget: async (target, user, team) =>
        validateTarget(target, user, team, targetDeps()),
      save: async (input, now) => {
        saved.push(input)

        return {
          _id: reportId,
          userId: input.userId,
          teamId: input.teamId,
          sessionId: '',
          origin: 'moderation',
          kind: 'bug',
          title: 'Content',
          description: input.reason,
          status: 'new',
          createdAt: now,
          expiresAt: now,
        }
      },
      consumeQuota: async () => ({ ok: true }),
      announce: async (report) => {
        issues.push(issueBody(report))
      },
      now: () => time,
      readConversation: async () => chat,
      membership: targetDeps().readMember,
      readBlock: async () => blocked,
      writeBlock: async (_team, _user, _member, value) => {
        blocked = value
      },
      ...overrides,
    }),
  )
  const send = (path: string, body: unknown, method = 'POST') =>
    root.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  return { root, saved, issues, send }
}

describe('moderation reports', () => {
  test('stores only the selected message text and sanitized reason, with a content-free support alert', async () => {
    const { send, saved, issues } = setup()
    const response = await send(`${base}/reports`, { target: message, reason: 'Check a@b.example' })

    expect(response.status).toBe(201)
    expect(saved).toEqual([
      {
        userId: me,
        teamId,
        target: { ...message, bot: false },
        reason: 'Check [•••]',
        excerpt: 'Test text from sender',
      },
    ])
    expect(issues).toEqual([
      {
        title: '[Moderation] Content report',
        description: `Open the report in Management → Support tickets.\n\nReport: ${reportId.toHexString()}`,
      },
    ])
  })

  test('accepts members, a public page, and a private Bot response only for a reader', async () => {
    const { send } = setup()

    for (const target of [member, page])
      expect((await send(`${base}/reports`, { target, reason: 'Review' })).status).toBe(201)
    expect(
      (await validateTarget(message, me, teamId, targetDeps({ role: 'assistant' }))).target,
    ).toEqual({ ...message, bot: true })
    await expect(validateTarget(message, me, teamId, targetDeps({}, null))).rejects.toMatchObject({
      status: 404,
    })
    await expect(validateTarget(message, peer, teamId, targetDeps())).rejects.toMatchObject({
      status: 404,
    })
    await expect(validateTarget(member, me, 'other-team', targetDeps())).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      validateTarget(
        { ...page, url: 'https://private.mexerica.page/' },
        me,
        undefined,
        targetDeps(),
      ),
    ).rejects.toMatchObject({ status: 404 })
  })

  test('rejects arbitrary page URLs, Bot callers, missing destination and excess sends', async () => {
    const normal = setup()

    for (const url of [
      'http://sample.mexerica.page/',
      'https://example.test/',
      `${page.url}?secret=1`,
    ])
      expect(
        (await normal.send(`${base}/reports`, { target: { ...page, url }, reason: 'Review' }))
          .status,
      ).toBe(400)
    expect(
      (await setup({}, false).send(`${base}/reports`, { target: member, reason: 'Review' })).status,
    ).toBe(403)
    const unavailable = setup({ reports: () => false })

    expect(await (await unavailable.root.request(`${base}/capabilities`)).json()).toEqual({
      reports: false,
      pages: false,
      blocks: true,
    })
    expect(
      (await unavailable.send(`${base}/reports`, { target: member, reason: 'Review' })).status,
    ).toBe(404)
    const capped = setup({
      consumeQuota: async () => ({
        ok: false,
        reason: 'interval',
        retryAt: new Date(time.getTime() + 1000),
      }),
    })
    const response = await capped.send(`${base}/reports`, { target: page, reason: 'Review' })

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('1')
    expect(capped.saved).toEqual([])
  })
})

describe('direct member blocks', () => {
  test('sets the signed-in participant’s own preference only', async () => {
    const { root, send } = setup()

    expect(await (await root.request(direct)).json()).toEqual({ memberId: peer, blocked: false })
    expect(await (await send(direct, { blocked: true }, 'PUT')).json()).toEqual({
      memberId: peer,
      blocked: true,
    })
    expect(await (await root.request(direct)).json()).toEqual({ memberId: peer, blocked: true })
    expect((await send(direct, { blocked: false, memberId: 'other' }, 'PUT')).status).toBe(400)
    expect(await (await send(direct, { blocked: false }, 'PUT')).json()).toEqual({
      memberId: peer,
      blocked: false,
    })
    expect((await setup({}, false).send(direct, { blocked: true }, 'PUT')).status).toBe(403)
  })

  test('never treats a nonparticipant, group, Bot chat or another team as a direct conversation', async () => {
    expect(directPeer(chat, 'admin-who-is-not-in-the-conversation')).toBeUndefined()
    expect(directPeer({ ...chat, group: true }, me)).toBeUndefined()
    expect(directPeer({ ...chat, participantIds: [me, 'other'] }, me)).toBeUndefined()
    expect(
      directPeer({ ...chat, participantIds: [], agentSessionIds: ['bot'] }, peer),
    ).toBeUndefined()

    for (const conversation of [
      { ...chat, group: true as const },
      { ...chat, teamId: 'other-team' },
    ])
      expect(
        (
          await setup({ readConversation: async () => conversation }).send(
            direct,
            { blocked: true },
            'PUT',
          )
        ).status,
      ).toBe(404)
  })

  test('a Bot or another person cannot turn a blocked direct chat into an unblocked group', async () => {
    const allowed = async (team: string, actor: string, others: string[]) =>
      team === teamId && actor === peer ? others.filter((id) => id !== me) : others
    const withBot = { ...chat, agentSessionIds: ['bot'] }

    expect(directPeer(withBot, me)).toBe(peer)
    await expect(assertDirectChannelContact(chat, allowed)).rejects.toMatchObject({ status: 403 })
    await expect(assertDirectChannelContact(withBot, allowed)).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      assertChatInvitation(withBot, peer, ['third-person'], allowed),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      assertChatInvitation({ ...withBot, participantIds: [] }, peer, [me], allowed),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      assertDirectChannelContact({ ...chat, group: true }, allowed),
    ).resolves.toBeUndefined()
    await expect(
      assertDirectChannelContact({ ...chat, teamId: 'another-team' }, allowed),
    ).resolves.toBeUndefined()
  })
})
