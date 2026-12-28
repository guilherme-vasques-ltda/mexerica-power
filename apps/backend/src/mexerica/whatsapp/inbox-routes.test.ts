import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { addDraftRoutes } from './draft-routes'
import { ownedBy } from './route-guards'
import { replyDrafts } from './reply-drafts'
import { memoryNumberStore } from './numbers'
import { createMexericaWhatsappRoutes } from './routes'

import type { ContactView } from './inbox'
import type { InboxRoutesStore } from './inbox-routes'
import type { WhatsappLink } from './routes'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

useReservedBoundary(noReservedBots)

const owner = new ObjectId().toHexString()
const stranger = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const bot = new ObjectId().toHexString()
const contactId = new ObjectId().toHexString()
const base = `/${team}/bots/${bot}`
const tokens: Record<string, object> = {
  owner: { user: { id: owner }, sessionId: 'app' },
  stranger: { user: { id: stranger }, sessionId: 'app' },
  cli: { user: { id: owner }, sessionId: 'app', cliToken: { id: 't1', kind: 'personal' } },
  run: { user: { id: owner }, sessionId: 'app', agentRun: true },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      ([owner, stranger].includes(userId) && teamId === team
        ? { role: 'member', team: {} }
        : null) as never,
    ),
})

const on: MexericaWhatsappSettings = {
  enabled: true,
  bridgeUrl: 'unix:/run/x.sock',
  bridgeToken: 'x'.repeat(40),
  sessionKey: 'k'.repeat(64),
  sessionKeyPrevious: undefined,
}

const contact: ContactView = {
  id: contactId,
  name: 'Maria',
  maskedNumber: '+55 •• ••••-••21',
  group: false,
  marked: false,
  unread: 2,
  lastAt: '2026-12-05T12:00:00.000Z',
}

function setup(settings = on, withInbox = true) {
  const calls: string[] = []
  const inbox: InboxRoutesStore = {
    contacts: async (botId, cursor) => {
      calls.push(`contacts:${botId === bot}:${cursor ? cursor.at.getTime() : '-'}`)

      return { contacts: [contact], next: null }
    },
    contact: async (_botId, id) => (id === contactId ? contact : null),
    messages: async (_botId, id) =>
      id === contactId
        ? {
            messages: [
              {
                id: 'm1',
                fromMe: false,
                by: 'contact',
                kind: 'text',
                text: 'oi',
                senderName: null,
                at: contact.lastAt,
              },
            ],
            next: null,
          }
        : null,
    update: async (_botId, id, patch) => {
      calls.push(`update:${JSON.stringify(patch)}`)

      return id === contactId
        ? { ...contact, ...('marked' in patch ? { marked: patch.marked! } : {}) }
        : null
    },
    forget: async (_botId, id) => {
      calls.push('forget')

      return id === contactId
    },
    wipe: async () => {
      calls.push('wipe')
    },
  }
  const numbers = memoryNumberStore()
  const ownBot = async (userId: string, teamId: string, botId: string) =>
    userId === owner && teamId === team && botId === bot
  const app = createMexericaWhatsappRoutes(settings, {
    numbers,
    replyList: {
      add: async (botId, id) => {
        calls.push(`list:add:${botId === bot && id === contactId}`)
      },
      remove: async (botId, id) => {
        calls.push(`list:remove:${botId === bot && id === contactId}`)
      },
      clear: async (botId) => {
        calls.push(`list:clear:${botId === bot}`)
      },
    },
    link: () => ({ connected: () => false }) as unknown as WhatsappLink,
    pictures: async (_botId, id) => (id === contactId ? 'AQID' : undefined),
    ownBot,
    ...(withInbox ? { inbox } : {}),
  }).onError(errorHandler)

  addDraftRoutes(app, ownedBy(ownBot), {
    numbers,
    ready: () => true,
    inbox: () => undefined,
    target: async () => null,
    send: async () => null,
    reserve: async () => ({ ok: true }),
    forget: async () => {},
    drafts: {
      ...replyDrafts(),
      list: async () => [],
      decide: async () => ({ status: 'discarded' }),
    },
  })
  const call = async (method: string, path: string, token = 'owner', body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()

    return { status: response.status, body: text ? JSON.parse(text) : null }
  }

  return { call, calls, numbers }
}

describe('WhatsApp inbox routes', () => {
  test('private review is available exclusively to the owner in an app session', async () => {
    const { call } = setup()
    const url = base + '/contacts/' + contactId + '/drafts'

    for (const [token, status] of [
      ['owner', 200],
      ['stranger', 404],
      ['cli', 403],
      ['run', 403],
    ] as const) {
      expect((await call('GET', url, token)).status).toBe(status)
      expect(
        (await call('POST', base + '/drafts/' + contactId + '/send', token, { revision: 1 }))
          .status,
      ).toBe(status)
    }
  })

  test('a contact picture goes to its owner only, as bytes, and none for a contact gone', async () => {
    const { call } = setup()
    const path = `${base}/contacts/${contactId}/picture`

    expect(await call('GET', path)).toEqual({ status: 200, body: { image: 'AQID' } })
    expect((await call('GET', `${base}/contacts/${'f'.repeat(24)}/picture`)).status).toBe(404)
    expect((await call('GET', path, 'stranger')).status).toBe(404)
  })

  test('only the owner, in an app, reads the inbox; a bot or the CLI never does', async () => {
    const { call, calls } = setup()

    expect((await call('GET', `${base}/contacts`)).body).toEqual({
      contacts: [contact],
      next: null,
    })
    expect((await call('GET', `${base}/contacts`, 'stranger')).status).toBe(404)
    expect((await call('GET', `${base}/contacts`, 'cli')).status).toBe(403)
    expect((await call('GET', `${base}/contacts`, 'run')).status).toBe(403)
    expect((await call('GET', `${base}/contacts/${contactId}/messages`, 'run')).status).toBe(403)
    expect((await call('DELETE', `${base}/inbox`, 'run')).status).toBe(403)
    expect(
      (await call('GET', `/${new ObjectId().toHexString()}/bots/${bot}/contacts`)).status,
    ).toBe(403)
    expect(calls).toEqual(['contacts:true:-'])
  })

  test('pages by cursor, reads one conversation and answers 404 for another bot’s', async () => {
    const { call, calls } = setup()

    await call('GET', `${base}/contacts?cursor=1764932400000.${contactId}`)
    expect(calls).toEqual(['contacts:true:1764932400000'])
    expect((await call('GET', `${base}/contacts?cursor=ontem`)).status).toBe(400)
    // A cursor inside a long transcript carries where its text goes on.
    const inside = `${base}/contacts/${contactId}/messages?cursor=1764932400000.${contactId}`

    expect((await call('GET', `${inside}.60000`)).status).toBe(200)
    expect((await call('GET', `${inside}.0`)).status).toBe(400)
    const read = await call('GET', `${base}/contacts/${contactId}/messages`)

    expect(read.body.contact).toEqual(contact)
    expect(read.body.messages[0]).toMatchObject({ text: 'oi', fromMe: false })
    expect(
      (await call('GET', `${base}/contacts/${new ObjectId().toHexString()}/messages`)).status,
    ).toBe(404)
  })

  test('marks, reads and deletes a conversation, and deletes the whole inbox', async () => {
    const { call, calls, numbers } = setup()

    await numbers.ensure({ botId: bot, teamId: team, ownerId: owner })

    expect(
      (await call('PATCH', `${base}/contacts/${contactId}`, 'owner', { marked: true })).body.marked,
    ).toBe(true)
    expect(
      (await call('PATCH', `${base}/contacts/${contactId}`, 'owner', { read: true })).status,
    ).toBe(200)
    expect((await call('PATCH', `${base}/contacts/${contactId}`, 'owner', {})).status).toBe(400)
    expect(
      (await call('PATCH', `${base}/contacts/${contactId}`, 'owner', { marked: true, run: 1 }))
        .status,
    ).toBe(400)
    expect(
      (await call('PATCH', `${base}/contacts/${contactId}`, 'stranger', { marked: true })).status,
    ).toBe(404)
    expect((await call('DELETE', `${base}/contacts/${contactId}`)).body).toEqual({ deleted: true })
    expect((await call('DELETE', `${base}/contacts/${new ObjectId().toHexString()}`)).status).toBe(
      404,
    )
    expect((await call('DELETE', `${base}/inbox`)).body).toEqual({ deleted: true })
    // Marking, deleting a conversation and deleting the inbox each change who the bot may answer.
    // The number's reply list changes first; the inbox mark follows it.
    expect(
      (await call('PATCH', `${base}/contacts/${contactId}`, 'owner', { marked: false })).status,
    ).toBe(200)
    expect(calls).toEqual([
      'list:add:true',
      'update:{"marked":true}',
      'update:{"read":true}',
      'list:remove:true',
      'forget',
      'list:remove:false',
      'forget',
      'list:clear:true',
      'wipe',
      'list:remove:true',
      'update:{"marked":false}',
    ])
  })

  test('off, or a server without the inbox, answers like an older server', async () => {
    expect((await setup({ ...on, enabled: false }).call('GET', `${base}/contacts`)).status).toBe(
      404,
    )
    expect((await setup(on, false).call('GET', `${base}/contacts`)).status).toBe(404)
  })
})
