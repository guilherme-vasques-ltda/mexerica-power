import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { DEFAULT_SETTINGS } from './settings'
import { mintTurnCredential, readTurnCredential } from './turn-credential'
import { createTurnMcpRoutes, turnMcp } from './turn-mcp'

import type { WhatsappNumber } from './numbers'
import type { TurnClaims } from './turn-credential'
import type { TurnMcpDeps } from './turn-mcp'

const key = (id: string) => ({ id, key: randomBytes(32) })
const keys = { current: key('k2'), previous: key('k1') }
const NOW = new Date('2026-12-05T20:00:00Z')

const claims = (patch: Partial<TurnClaims> = {}): TurnClaims => ({
  botId: 'bot',
  teamId: 'team',
  ownerId: 'owner',
  generation: 4,
  leaseId: 'lease',
  contactIds: ['c1'],
  expiresAt: NOW.getTime() + 60_000,
  ...patch,
})

const number = (patch: Partial<WhatsappNumber> = {}): WhatsappNumber => ({
  botId: 'bot',
  teamId: 'team',
  ownerId: 'owner',
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: { ...DEFAULT_SETTINGS, power: 'reply-direct', sendMode: 'auto' },
  risk: null,
  generation: 4,
  replyTo: ['c1', 'c2'],
  updatedAt: NOW,
  ...patch,
})

function setup(options: { number?: WhatsappNumber; held?: () => boolean } = {}) {
  const sent: unknown[] = []
  const deps: TurnMcpDeps = {
    keys: () => keys,
    now: () => NOW,
    held: async () => options.held?.() ?? true,
    ready: () => true,
    numbers: { get: async () => options.number ?? number() },
    inbox: () =>
      ({
        contacts: async () => ({ contacts: [{ id: 'c1' }, { id: 'c2' }], next: null }),
        contact: async (_bot: string, id: string) => ({ id }),
        messages: async (_bot: string, id: string) => ({
          messages: [{ id: `m-${id}` }],
          next: null,
        }),
        update: async () => null,
      }) as never,
    target: async (_bot, contactId) => ({
      contactId,
      chat: `${contactId}@s.whatsapp.net`,
      group: false,
      marked: true,
      lastIn: null,
    }),
    reserve: async () => ({ ok: true }),
    send: async (params) => {
      sent.push(params)

      return { id: 'W1' }
    },
    sleep: async () => {},
  }

  return { deps, sent }
}

const call = (name: string, args: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: { label: 'step', ...args } },
})

describe('turn credential', () => {
  test('reads back what this server signed, with either key, until it expires', () => {
    const token = mintTurnCredential(keys, claims())

    expect(readTurnCredential(keys, token, NOW)).toEqual(claims())
    expect(readTurnCredential({ current: key('k3'), previous: keys.current }, token, NOW)).toEqual(
      claims(),
    )
    expect(readTurnCredential(keys, token, new Date(NOW.getTime() + 60_000))).toBeNull()
  })

  test('refuses another key, a changed body, and a credential without contacts', () => {
    const token = mintTurnCredential(keys, claims())
    const [prefix, , mac] = token.split('.')
    const forged = Buffer.from(JSON.stringify(claims({ contactIds: ['c1', 'c2'] }))).toString(
      'base64url',
    )

    expect(readTurnCredential({ current: key('other') }, token, NOW)).toBeNull()
    expect(readTurnCredential(keys, `${prefix}.${forged}.${mac}`, NOW)).toBeNull()
    expect(readTurnCredential(keys, `${token}.x`, NOW)).toBeNull()
    expect(
      readTurnCredential(keys, mintTurnCredential(keys, claims({ contactIds: [] })), NOW),
    ).toBeNull()
  })
})

describe('turn MCP', () => {
  test('lists the WhatsApp tools and only the contacts of the batch', async () => {
    const { deps } = setup()
    const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))

    expect(turn?.surface.serverName).toBe('mexerica-whatsapp')
    expect(Object.keys(turn?.tools ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
      'whatsapp_contacts',
      'whatsapp_messages',
      'whatsapp_reply',
    ])
    const listed = await turn?.tools.whatsapp_contacts?.({ label: 'step' })

    expect(JSON.stringify(listed)).toContain('c1')
    expect(JSON.stringify(listed)).not.toContain('c2')
  })

  test('refuses to read or answer a contact outside the batch', async () => {
    const { deps, sent } = setup()
    const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))
    const read = await turn?.tools.whatsapp_messages?.({ label: 'step', contactId: 'c2' })
    const reply = await turn?.tools.whatsapp_reply?.({ label: 'step', contactId: 'c2', text: 'oi' })
    const own = await turn?.tools.whatsapp_reply?.({ label: 'step', contactId: 'c1', text: 'oi' })

    expect(read).toMatchObject({ isError: true })
    expect(reply).toMatchObject({ isError: true })
    expect(own).not.toMatchObject({ isError: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'c1@s.whatsapp.net', generation: 4 })
  })

  test('stops once the lease is gone or the number is another attempt', async () => {
    let held = true
    const { deps, sent } = setup({ held: () => held })
    const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))

    held = false
    const late = await turn?.tools.whatsapp_reply?.({ label: 'step', contactId: 'c1', text: 'oi' })

    expect(late).toMatchObject({ isError: true })
    expect(sent).toHaveLength(0)
    expect(await turnMcp(deps, mintTurnCredential(keys, claims()))).toBeNull()
    expect(
      await turnMcp(
        setup({ number: number({ generation: 5 }) }).deps,
        mintTurnCredential(keys, claims()),
      ),
    ).toBeNull()
    expect(
      await turnMcp(
        setup({ number: number({ state: 'disconnected' as never }) }).deps,
        mintTurnCredential(keys, claims()),
      ),
    ).toBeNull()
  })

  test('the route answers only a live turn credential', async () => {
    const { deps } = setup()
    const app = createTurnMcpRoutes(() => deps)
    const post = (authorization?: string) =>
      app.request('/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })

    expect((await post()).status).toBe(401)
    expect((await post('Bearer nope')).status).toBe(401)
    expect(
      (await createTurnMcpRoutes(() => undefined).request('/mcp', { method: 'POST' })).status,
    ).toBe(401)
    const ok = await post(`Bearer ${mintTurnCredential(keys, claims())}`)

    expect(ok.status).toBe(200)
    expect(JSON.stringify(await ok.json())).toContain('whatsapp_reply')
    expect(call('x', {}).method).toBe('tools/call')
  })
})
