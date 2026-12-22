import { describe, expect, test } from 'bun:test'

import { whatsappToolModule } from './bot-tools'
import { receiveMessage } from './inbox-intake'
import { DEFAULT_SETTINGS } from './settings'
import { createSuspension } from './suspension'
import { wakeBot } from './wake-worker'

import type { InstanceKey, InstanceRow, PluginStore } from '../plugins/platform/store'
import type { BotToolDeps } from './bot-tools'
import type { BridgeEvents } from './bridge-client'
import type { WhatsappNumber } from './numbers'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ID = 'mexerica.whatsapp'

const number = (botId = 'bot', teamId = 'team', ownerId = 'owner'): WhatsappNumber => ({
  botId,
  teamId,
  ownerId,
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: { ...DEFAULT_SETTINGS, power: 'reply-direct', sendMode: 'auto' },
  risk: null,
  generation: 4,
  replyTo: ['c1'],
  updatedAt: new Date(),
})

/** A store holding only the switched-off subjects, and counting every read. */
function fakeStore(off: [InstanceKey['subjectKind'], string][] = [], fail = false) {
  const reads: InstanceKey[] = []
  const store: PluginStore = {
    get: async (key) => {
      reads.push(key)
      if (fail) throw new Error('database down')
      const hit = off.some(([kind, id]) => kind === key.subjectKind && id === key.subjectId)

      return hit && key.pluginId === ID
        ? {
            found: true,
            row: {
              ...key,
              desired: 'inactive',
              denied: [],
              approved: [],
            } as unknown as InstanceRow,
          }
        : { found: false }
    },
  }

  return { store, reads }
}

const on = (store: PluginStore) => createSuspension({ enabled: () => true, store })

describe('WhatsApp suspension by the plugin platform', () => {
  test('with the platform off nothing is read and nothing is suspended', async () => {
    const { store, reads } = fakeStore([['team', 'team']], true)

    expect(await createSuspension({ enabled: () => false, store })(number())).toBe(false)
    expect(reads).toEqual([])
  })

  test('without a record nothing is suspended', async () => {
    expect(await on(fakeStore().store)(number())).toBe(false)
  })

  test.each([
    ['team', 'team'],
    ['user', 'owner'],
    ['bot', 'bot'],
    ['channel', 'bot'],
  ] as const)('a suspended %s suspends the number, but not another team’s', async (kind, id) => {
    const suspended = on(fakeStore([[kind, id]]).store)

    expect(await suspended(number())).toBe(true)
    expect(await suspended(number('bot2', 'team2', 'owner2'))).toBe(false)
  })

  test('a failure to read suspends', async () => {
    expect(await on(fakeStore([], true).store)(number())).toBe(true)
  })
})

const event: BridgeEvents['message.received'] = {
  account: 'bot',
  generation: 4,
  id: 'ABC123',
  chat: '5511987654321@s.whatsapp.net',
  sender: '5511987654321@s.whatsapp.net',
  fromMe: false,
  group: false,
  kind: 'text',
  text: 'oi',
  timestamp: Math.floor(Date.now() / 1000),
}

describe('a suspended number', () => {
  test('takes no message and no media, while another number still does', async () => {
    const stored: string[] = []
    const media: string[] = []
    const numbers = { get: async (id: string) => number(id) }
    const deps = {
      numbers,
      suspended: async (n: { botId: string }) => n.botId === 'bot',
      inbox: {
        receive: async (botId: string) => {
          stored.push(botId)

          return true
        },
      },
      transcribe: async (n: WhatsappNumber) => {
        media.push(n.botId)
      },
      store: async (n: WhatsappNumber) => {
        media.push(n.botId)
      },
    }
    const withMedia = (account: string) => ({
      ...event,
      account,
      media: { kind: 'audio' } as never,
    })

    expect(await receiveMessage(deps, withMedia('bot'))).toBe(false)
    expect(await receiveMessage(deps, withMedia('bot2'))).toBe(true)
    expect(stored).toEqual(['bot2'])
    expect(media).toEqual(['bot2', 'bot2'])
  })

  test('a message that enters and is suspended meanwhile is dropped at the last look', async () => {
    let off = false
    const deps = {
      numbers: { get: async () => number() },
      suspended: async () => off,
      inbox: {
        receive: async (
          _b: string,
          _e: unknown,
          _n: Date,
          options?: { stillLive?: () => Promise<boolean> },
        ) => {
          off = true

          return (await options?.stillLive?.()) === true
        },
      },
    }

    expect(await receiveMessage(deps, event)).toBe(false)
  })

  test('is not woken', async () => {
    let looked = false
    const deps = {
      numbers: { all: async function* () {}, get: async () => number() },
      suspended: async () => true,
      liveInboxId: async () => {
        looked = true

        return null
      },
    }

    expect(await wakeBot(deps, number())).toBeNull()
    expect(looked).toBe(false)
  })

  const ctx: PreviewToolContext = {
    userId: 'owner',
    teamId: 'team',
    sessionId: 'bot',
    locale: 'pt-BR',
  }
  const toolDeps = (suspended: boolean) => {
    const sent: unknown[] = []
    const deps: BotToolDeps = {
      ready: () => true,
      suspended: async () => suspended,
      numbers: { get: async () => number() },
      inbox: () => ({
        contacts: async () => ({ contacts: [], next: null }),
        messages: async () => ({ messages: [], next: null }),
        update: async () => null,
        keepSent: async () => true,
      }),
      target: async () => ({
        contactId: 'c1',
        chat: '5511900001111@s.whatsapp.net',
        group: false,
        marked: true,
        lastIn: null,
      }),
      reserve: async () => ({ ok: true }),
      forget: async () => {},
      send: async (params) => {
        sent.push(params)

        return { id: 'W1' }
      },
    }

    return { deps, sent }
  }

  test('offers no tools and sends no reply', async () => {
    const off = toolDeps(true)
    const live = toolDeps(false)

    expect((await whatsappToolModule(off.deps, ctx)).definitions).toEqual([])
    const handler = (await whatsappToolModule(live.deps, ctx)).handlers(ctx).whatsapp_reply!

    await handler({ label: 'x', contactId: 'c1', text: 'Olá' })
    expect(live.sent).toHaveLength(1)
    expect(off.sent).toEqual([])
  })

  test('a reply suspended after it was read does not leave', async () => {
    const { deps, sent } = toolDeps(false)
    let reads = 0
    const module = await whatsappToolModule({ ...deps, suspended: async () => ++reads > 2 }, ctx)
    const result = (await module.handlers(ctx).whatsapp_reply!({
      label: 'x',
      contactId: 'c1',
      text: 'Olá',
    })) as { content: { text: string }[] }

    expect(sent).toEqual([])
    expect(result.content[0]!.text).toContain('unavailable')
  })
})
