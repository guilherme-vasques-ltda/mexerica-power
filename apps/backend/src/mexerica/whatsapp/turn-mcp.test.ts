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
  runtimeId: 'r1',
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

type Setup = {
  number?: () => WhatsappNumber
  held?: () => boolean
  alive?: () => boolean
  runtime?: () => string | null
  marked?: () => boolean
  now?: () => Date
  reserve?: TurnMcpDeps['reserve']
  sleep?: () => void
}

function setup(options: Setup = {}) {
  const sent: unknown[] = []
  const deps: TurnMcpDeps = {
    keys: () => keys,
    now: options.now ?? (() => NOW),
    held: async () => options.held?.() ?? true,
    botAlive: async () => options.alive?.() ?? true,
    runtimeLive: async (turn) => (options.runtime ? options.runtime() : 'r1') === turn.runtimeId,
    ready: () => true,
    numbers: { get: async () => options.number?.() ?? number() },
    inbox: () =>
      ({
        contacts: async () => ({ contacts: [{ id: 'c1' }, { id: 'c2' }], next: null }),
        contact: async (_bot: string, id: string) => ({
          id,
          group: false,
          marked: options.marked?.() ?? true,
        }),
        messages: async (_bot: string, id: string) => ({
          messages: [{ id: `m-${id}` }],
          next: null,
        }),
        update: async () => null,
        keepSent: async () => true,
      }) as never,
    target: async (_bot, contactId) => ({
      contactId,
      chat: `${contactId}@s.whatsapp.net`,
      group: false,
      marked: true,
      lastIn: null,
    }),
    reserve: options.reserve ?? (async () => ({ ok: true })),
    forget: async () => {},
    send: async (params) => {
      sent.push(params)

      return { id: 'W1' }
    },
    sleep: async () => options.sleep?.(),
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

  test('a turn outsiders woke never sends the bot’s files', async () => {
    const { deps, sent } = setup()
    const file = async () => {
      throw new Error('never asked')
    }
    const turn = await turnMcp({ ...deps, file }, mintTurnCredential(keys, claims()))
    const args = { label: 'step', contactId: 'c1', text: 'oi', fileId: 'f1' }

    expect(JSON.stringify(turn?.surface.toolDefinitions)).not.toContain('fileId')
    expect(await turn?.tools.whatsapp_reply?.(args)).toMatchObject({ isError: true })
    expect(sent).toEqual([])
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
        setup({ number: () => number({ generation: 5 }) }).deps,
        mintTurnCredential(keys, claims()),
      ),
    ).toBeNull()
    expect(
      await turnMcp(
        setup({ number: () => number({ state: 'disconnected' as never }) }).deps,
        mintTurnCredential(keys, claims()),
      ),
    ).toBeNull()
  })

  test('ends once the bot is no longer on the runtime the turn was sent to', async () => {
    let runtime: string | null = 'r1'
    const { deps, sent } = setup({ runtime: () => runtime })
    const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))

    runtime = null
    const late = await turn?.tools.whatsapp_reply?.({ label: 'step', contactId: 'c1', text: 'oi' })

    expect(late).toMatchObject({ isError: true })
    expect(sent).toHaveLength(0)
    expect(await turnMcp(deps, mintTurnCredential(keys, claims()))).toBeNull()
    runtime = 'r2'
    expect(await turnMcp(deps, mintTurnCredential(keys, claims()))).toBeNull()
    expect(
      readTurnCredential(keys, mintTurnCredential(keys, claims({ runtimeId: '' })), NOW),
    ).toBeNull()
  })

  test('follows the owner: unmarking, the reply list, the bot and its owner end the turn', async () => {
    const credential = mintTurnCredential(keys, claims())
    let marked = true
    let replyTo = ['c1', 'c2']
    let alive = true
    const { deps, sent } = setup({
      marked: () => marked,
      alive: () => alive,
      number: () => number({ replyTo }),
    })
    const turn = await turnMcp(deps, credential)
    const read = () => turn?.tools.whatsapp_messages?.({ label: 'step', contactId: 'c1' })

    expect(await read()).not.toMatchObject({ isError: true })
    marked = false
    expect(await read()).toMatchObject({ isError: true })
    expect(await turnMcp(deps, credential)).toBeNull()
    marked = true
    replyTo = ['c2']
    expect(await read()).toMatchObject({ isError: true })
    expect(await turnMcp(deps, credential)).toBeNull()
    replyTo = ['c1']
    alive = false
    expect(await read()).toMatchObject({ isError: true })
    expect(await turnMcp(deps, credential)).toBeNull()
    alive = true
    expect(await read()).not.toMatchObject({ isError: true })
    expect(
      await turnMcp(
        setup({ number: () => number({ settings: { ...DEFAULT_SETTINGS, power: 'view' } }) }).deps,
        credential,
      ),
    ).toBeNull()
    expect(sent).toHaveLength(0)
  })

  test('a reply that waited sends nothing once the turn ended meanwhile', async () => {
    for (const end of ['lease', 'expiry', 'unmarked', 'runtime'] as const) {
      let held = true
      let marked = true
      let runtime: string | null = 'r1'
      let now = NOW
      let reserved = 0
      const { deps, sent } = setup({
        held: () => held,
        marked: () => marked,
        runtime: () => runtime,
        now: () => now,
        reserve: async () => (reserved++ ? { ok: true } : { ok: false, waitMs: 1000 }),
        sleep: () => {
          if (end === 'lease') held = false
          if (end === 'expiry') now = new Date(NOW.getTime() + 60_000)
          if (end === 'unmarked') marked = false
          if (end === 'runtime') runtime = null
        },
      })
      const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))
      const reply = await turn?.tools.whatsapp_reply?.({
        label: 'step',
        contactId: 'c1',
        text: 'oi',
      })

      expect(JSON.stringify(reply)).not.toContain('"sent"')
      expect(sent).toHaveLength(0)
    }
  })

  test('the owner switching to ask or changing choices right before the send stops it', async () => {
    for (const change of ['ask', 'policy'] as const) {
      let reads = 0
      const { deps, sent } = setup({
        number: () =>
          ++reads < 6
            ? number({ policyRev: 1 })
            : number(
                change === 'ask'
                  ? {
                      policyRev: 1,
                      settings: { ...DEFAULT_SETTINGS, power: 'reply-direct', sendMode: 'ask' },
                    }
                  : { policyRev: 2 },
              ),
      })
      const turn = await turnMcp(deps, mintTurnCredential(keys, claims()))
      const reply = await turn?.tools.whatsapp_reply?.({
        label: 'step',
        contactId: 'c1',
        text: 'oi',
      })

      expect(JSON.stringify(reply)).not.toContain('"sent"')
      expect(sent).toHaveLength(0)
    }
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
