import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { Hono } from 'hono'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { addDraftRoutes } from './draft-routes'
import { drafts } from './draft-store'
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
