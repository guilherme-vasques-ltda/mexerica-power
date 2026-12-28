import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { Hono } from 'hono'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { addDraftRoutes } from './draft-routes'
import { drafts, forgetText } from './draft-store'
import { hostInboxNoticeStore } from './host-inbox'
import { inboxContacts, inboxes, inboxMessages, mongoInbox } from './inbox'
import { replyTarget } from './inbox-reply'
import { replyDrafts } from './reply-drafts'
import { reply } from './reply-send'
import { sessionSealKeys } from './session-crypto'

import type { BotToolDeps } from './reply-send'
import type { WhatsappNumber } from './numbers'
import type { ReplyTarget } from './inbox-reply'
import type { AuthVariables } from '@/lib/identity/request-variables'

const _id = new ObjectId()
const userId = _id.toHexString()
const teamId = 'team'
const contactId = new ObjectId().toHexString()

async function setup(host = true, group = false) {
  const botId = new ObjectId().toHexString()
  const owner = { botId, teamId, userId }
  const number: WhatsappNumber = {
    botId,
    ownerId: userId,
    teamId,
    generation: 3,
    replyTo: [contactId],
    state: 'connected',
    maskedNumber: '***123',
    pairedAt: null,
    pairingUntil: null,
    risk: null,
    updatedAt: new Date(),
    settings: group
      ? { power: 'reply-groups', sendMode: 'auto' }
      : { power: 'reply-direct', sendMode: 'ask' },
  }
  const target: ReplyTarget = {
    contactId,
    chat: 'chat',
    group,
    marked: true,
    lastIn: new Date(),
    latest: new ObjectId().toHexString(),
  }
  const store = replyDrafts(host ? undefined : sessionSealKeys(randomBytes(32).toString('hex')))
  const sent: unknown[] = []
  const deps: BotToolDeps = {
    ready: () => true,
    drafts: store,
    numbers: { get: async () => number },
    target: async () => target,
    inbox: () => undefined,
    reserve: async () => ({ ok: true }),
    forget: async () => {},
    send: async (params) => {
      sent.push(params)

      return { id: 'sent' }
    },
  }
  const text = group ? 'CPF 529.982.247-25' : 'private proposal'
  const result = await reply(
    deps,
    { teamId, userId, sessionId: botId, locale: 'pt-BR' },
    { contactId, text },
  )

  expect(result).toEqual({ status: 'pending_review' })
  expect(sent).toHaveLength(0)
  const [row] = await store.list(owner, contactId, deps)

  expect(row?.text).toBe(text)
  expect(row?.reference).toBe(target.latest)
  expect(row?.valid).toBe(true)
  const id = row!.id
  const stored = await drafts().findOne({ botId })

  expect(JSON.stringify(stored)).not.toContain(text)
  expect(Boolean(stored?.sealed)).toBe(!host)
  expect(stored!.expiresAt.getTime() - stored!.createdAt.getTime()).toBe(86_400_000)
  const send = (edit?: string) => store.decide(owner, id, 1, deps, 'send', edit)

  return { store, owner, deps, target, number, sent, send, id }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('WhatsApp draft review', () => {
  beforeAll(async () => {
    await connectDb()
    await db().collection('users').insertOne({ _id })
  })
  afterAll(async () => {
    await drafts().deleteMany({ userId })
    await db().collection('users').deleteOne({ _id })
    await closeDb()
  })

  for (const host of [true, false]) {
    test(`a group in the ${host ? 'local' : 'server'} inbox has its own review identity`, async () => {
      const { owner, number, deps, store, sent } = await setup(host, true)
      const { botId } = owner
      const keys = sessionSealKeys(randomBytes(32).toString('hex'))
      const local = hostInboxNoticeStore(
        async () => new Map([['A', { senderName: 'Author', text: 'question' }]]),
      )
      const remote = mongoInbox(() => keys)
      const inbox = host ? local : remote
      const now = new Date()
      const message = {
        group: true,
        id: 'A',
        timestamp: Math.floor(now.getTime() / 1000),
        fromMe: false,
        kind: 'text' as const,
      }

      try {
        for (const key of ['a', 'b']) {
          if (host)
            await local.receiveNotice(
              botId,
              {
                ...message,
                account: botId,
                chatKey: key.repeat(64),
              },
              now,
            )
          else
            await remote.receive(
              botId,
              {
                ...message,
                sender: 'participant',
                pushName: 'Author',
                chat: key + '@g.us',
                text: 'question',
              },
              now,
            )
        }
        const { contacts } = await inbox.contacts(botId)
        const contact = contacts[0]!
        const code = contact.groupCode

        expect(code).toMatch(/^[A-F0-9]{10}$/)
        expect(code).not.toBe(contacts[1]!.groupCode)
        expect(contact.name).toBeNull()
        await inbox.update(botId, contact.id, { marked: true })
        number.replyTo = [contact.id]
        deps.target = (...args) =>
          host ? local.replyTargetHost(...args) : replyTarget(keys, ...args)
        const target = (await deps.target(botId, contact.id))!

        await store.propose(number, target, 'answer')
        const [draft] = await store.list(owner, contact.id, deps)

        expect(draft).toMatchObject({ groupCode: code, valid: true })
        expect((await inbox.messages(botId, contact.id))?.messages[0]).toMatchObject({
          id: draft!.reference,
          senderName: 'Author',
          text: 'question',
        })
        expect(sent).toHaveLength(0)
        await store.decide(owner, draft!.id, 1, deps, 'send', 'edited')
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ text: 'edited', to: target.chat })
      } finally {
        await inboxMessages().deleteMany({ botId })
        await inboxContacts().deleteMany({ botId })
        await inboxes().deleteMany({ botId })
      }
    })
  }

  test('two replicas recover sealed host drafts and share one decision', async () => {
    const { owner, target, deps, number, sent, id } = await setup()
    const saved = new Map<string, string>()
    const requests: string[] = []
    const replica = () =>
      replyDrafts(undefined, async () => ({
        features: new Set(['inbox.draft']),
        request: async (method, params) => {
          const p = params as { id: string; action: string; text: string }

          expect(method).toBe('inbox.draft')
          expect(params).toMatchObject({
            account: owner.botId,
            generation: number.generation,
            chatKey: target.chatKey,
          })
          requests.push(p.action)
          if (p.action === 'write') saved.set(p.id, p.text)
          if (p.action === 'delete') saved.delete(p.id)

          return { ok: true, text: saved.get(p.id) }
        },
      }))
    const first = replica()
    const second = replica()

    forgetText(id)
    target.chatKey = 'c'.repeat(64)
    await first.propose(number, target, 'local only')
    expect(requests).toEqual(['write'])
    expect(sent).toHaveLength(0)
    expect(JSON.stringify(await drafts().find(owner).toArray())).not.toContain('local only')
    const [row] = await second.list(owner, contactId, deps)

    expect(row?.text).toBe('local only')
    expect(await first.list(owner, contactId, deps)).toEqual([row!])
    expect((await second.decide(owner, row!.id, 1, deps, 'discard')).status).toBe('discarded')
    expect(await first.list(owner, contactId, deps)).toEqual([])
    expect(saved.size).toBe(0)
    await first.propose(number, target, 'new')
    const [next] = await second.list(owner, contactId, deps)

    await Promise.all(
      [first, second].map((store) => store.decide(owner, next!.id, 1, deps, 'send', 'edited')),
    )
    expect(sent).toHaveLength(1)
    expect(saved.size).toBe(0)
  })

  for (const count of [9, 10, 11]) {
    test(`unavailable local drafts do not hide a new one after ${count} orphans`, async () => {
      const { owner, store, number, target, deps } = await setup()

      for (let i = 1; i < count; i++) await store.propose(number, target, 'old')
      const old = await drafts().find(owner).toArray()

      for (const row of old) forgetText(row._id.toHexString())
      await store.propose(number, target, 'new')
      expect((await store.list(owner, contactId, deps)).map((d) => d.text)).toEqual(['new'])
      expect(await drafts().countDocuments(owner)).toBe(count + 1)
    })
  }

  test('review keeps the original quote and shows the newest context separately', async () => {
    const { owner, store, number, target, deps } = await setup()
    const quote = target.latest!

    target.quote = { id: 'A', fromMe: false }
    await store.propose(number, target, 'answer', quote)
    target.latest = new ObjectId().toHexString()
    const row = (await store.list(owner, contactId, deps)).find((d) => d.text === 'answer')!

    expect(row.valid).toBe(false)
    expect(await store.review(owner, row.id, 1, deps)).toEqual({ status: 'reviewed' })
    expect(await store.list(owner, contactId, deps)).toContainEqual(
      expect.objectContaining({ id: row.id, reference: quote, latest: target.latest, valid: true }),
    )
  })

  test('two concurrent edits, one dispatch to the original destination', async () => {
    const { send, sent } = await setup(false)
    const results = await Promise.all([send('edited'), send('edited')])

    expect(results.map((r) => r.status).sort((a, b) => a.localeCompare(b))).toEqual([
      'review_again',
      'sent',
    ])
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ text: 'edited', to: 'chat', generation: 3 })
  })

  test('private decision, strict destination, discard and replay', async () => {
    const { store, owner, id, deps, sent, send } = await setup()
    const app = new Hono<{ Variables: AuthVariables }>().onError(errorHandler)

    addDraftRoutes(app, async () => owner, deps)
    const path = '/team/bots/' + owner.botId + '/drafts/' + id
    const post = (action: string, body: unknown) =>
      app.request(path + '/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

    expect(await store.list({ ...owner, userId: 'other' }, contactId, deps)).toEqual([])
    expect((await post('send', { revision: 1, text: 'edit', contactId: 'other' })).status).toBe(400)
    expect((await post('send', { revision: 1, text: '  ' })).status).toBe(400)
    expect(await (await post('discard', { revision: 1 })).json()).toEqual({ status: 'discarded' })
    await send()
    expect(sent).toEqual([])
  })

  for (const change of [
    'generation',
    'policy',
    'new message',
    'removed',
    'disconnected',
    'destination',
    'unmarked',
    'expired',
    'suspended',
    'blocked',
  ]) {
    test('stops after reservation: ' + change, async () => {
      const { owner, number, target, deps, send, sent } = await setup()

      deps.reserve = async () => {
        switch (change) {
          case 'generation':
            number.generation++
            break
          case 'policy':
            number.policyRev = 2
            break
          case 'new message':
            target.latest = 'different'
            break
          case 'removed':
            deps.target = async () => null
            break
          case 'disconnected':
            number.state = 'off'
            break
          case 'destination':
            target.chat = 'other'
            break
          case 'unmarked':
            target.marked = false
            break
          case 'suspended':
            deps.suspended = async () => true
            break
          case 'blocked':
            await db()
              .collection('users')
              .updateOne({ _id }, { $set: { mexericaBlockedAt: new Date() } })
            break
        }

        return { ok: true }
      }
      if (change === 'expired')
        await drafts().updateOne(owner, { $set: { expiresAt: new Date(0) } })
      try {
        expect((await send()).status).toBe('review_again')
        expect(sent).toEqual([])
      } finally {
        await db()
          .collection('users')
          .updateOne({ _id }, { $unset: { mexericaBlockedAt: 1 } })
      }
    })
  }

  test('review refreshes context but cannot move a proposal to a different chat', async () => {
    const { target, store, owner, id, deps, send, sent } = await setup()

    target.latest = new ObjectId().toHexString()
    expect((await send()).status).toBe('review_again')
    expect((await store.review(owner, id, 2, deps)).status).toBe('reviewed')
    expect((await store.list(owner, contactId, deps))[0]).toMatchObject({
      revision: 3,
      reference: target.latest,
      valid: true,
    })
    expect(sent).toEqual([])
    target.chat = 'other'
    expect((await store.review(owner, id, 3, deps)).status).toBe('unavailable')
    expect(sent).toEqual([])
  })

  test('the last check still applies after the host reconnects', async () => {
    const { deps, send, number, sent } = await setup()

    deps.send = async (_, verify) => {
      number.policyRev = 5
      if (await verify?.()) sent.push('unexpected')
      throw Object.assign(new Error('Simulated bridge failure'), { code: 'stale' })
    }
    expect((await send()).status).toBe('unavailable')
    expect(sent).toEqual([])
  })

  test('a response without a receipt closes the draft', async () => {
    const { deps, send, sent } = await setup()

    deps.send = async (params) => {
      sent.push(params)

      return {}
    }
    expect((await send()).status).toBe('delivery_unknown')
    await send()
    expect(sent).toHaveLength(1)
  })

  test('only a definite refusal can be reviewed again, with a fresh revision', async () => {
    const { deps, send, store, owner, id } = await setup()
    let calls = 0

    deps.send = async () => {
      calls++
      throw Object.assign(new Error('Simulated bridge failure'), {
        code: calls === 1 ? 'not_connected' : 'timeout',
      })
    }
    expect((await send()).status).toBe('unavailable')
    expect((await send()).status).toBe('review_again')
    expect((await store.decide(owner, id, 2, deps, 'send')).status).toBe('delivery_unknown')
    await store.decide(owner, id, 2, deps, 'send')
    expect(calls).toBe(2)
  })

  test('automatic group text containing sensitive data goes to private review', async () => {
    const { send, sent } = await setup(true, true)

    expect((await send('safe')).status).toBe('sent')
    expect(sent).toHaveLength(1)
  })
})
