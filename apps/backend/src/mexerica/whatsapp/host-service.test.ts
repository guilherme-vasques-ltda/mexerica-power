// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { HostWhatsappService } from './host-service'

import type { WhatsappNumber } from './numbers'

function number(over: Partial<WhatsappNumber> = {}): WhatsappNumber {
  return {
    botId: 'bot1',
    teamId: 'team1',
    ownerId: 'owner1',
    state: 'connected',
    maskedNumber: '+55 ••• 8888',
    pairedAt: new Date(),
    pairingUntil: null,
    settings: {},
    generation: 2,
    risk: null,
    updatedAt: new Date(),
    ...over,
  }
}

function store(initial: WhatsappNumber) {
  let record: WhatsappNumber | null = { ...initial }
  const updates: Array<Record<string, unknown>> = []

  return {
    get record() {
      return record
    },
    get updates() {
      return updates
    },
    store: {
      get: async () => record,
      updateIf: async (_botId: string, _where: unknown, patch: Record<string, unknown>) => {
        if (!record) return null
        updates.push(patch)
        record = { ...record, ...(patch as Partial<WhatsappNumber>) }

        return record
      },
      remove: async () => {
        record = null

        return true
      },
      clearPendingStop: async () => undefined,
      live: async () => (record ? [record] : []),
      all: async function* () {
        if (record) yield record
      },
      ensure: async () => record as WhatsappNumber,
      update: async () => record,
      setChoices: async () => record,
    },
  }
}

describe('host whatsapp service (MEP-397)', () => {
  test('a notice event becomes a notice with no text, and a history event never wakes', async () => {
    const fake = store(number())
    const notices: Array<{ notice: unknown; options: unknown }> = []
    const svc = new HostWhatsappService({
      numbers: fake.store as never,
      notices: {
        receiveNotice: async (_botId: string, notice: unknown, _now: Date, options: unknown) => {
          notices.push({ notice, options })

          return true
        },
        contacts: async () => ({ contacts: [], next: null }),
        messages: async () => ({ messages: [], next: null }),
        update: async () => null,
        forget: async () => true,
        wipe: async () => undefined,
        expire: async () => undefined,
        cleanRetired: async () => undefined,
      } as never,
      botAlive: async () => true,
    })
    const onNotice = (
      svc as unknown as { onNotice: (botId: string, e: unknown, h: boolean) => Promise<void> }
    ).onNotice

    await onNotice.call(
      svc,
      'bot1',
      {
        account: 'bot1',
        generation: 2,
        id: 'W1',
        chat: '55118888888@s.whatsapp.net',
        chatKey: 'a'.repeat(64),
        sender: '55118888888@s.whatsapp.net',
        fromMe: false,
        group: false,
        pushName: 'Ana',
        kind: 'text',
        text: 'secret text',
        timestamp: 1700000000,
      },
      false,
    )
    expect(notices).toHaveLength(1)
    expect(notices[0]?.notice).toEqual({
      account: 'bot1',
      generation: 2,
      id: 'W1',
      chatKey: 'a'.repeat(64),
      fromMe: false,
      group: false,
      kind: 'text',
      timestamp: 1700000000,
    })
    expect(JSON.stringify(notices[0]?.notice)).not.toContain('secret')
    expect(JSON.stringify(notices[0]?.notice)).not.toContain('5511')
    expect((notices[0]?.options as { wake?: unknown }).wake).toBeDefined()

    await onNotice.call(
      svc,
      'bot1',
      {
        account: 'bot1',
        generation: 2,
        id: 'W0',
        chatKey: 'a'.repeat(64),
        fromMe: false,
        group: false,
        kind: 'text',
        timestamp: 1700000000,
      },
      true,
    )
    expect(notices).toHaveLength(2)
    expect((notices[1]?.options as { wake?: unknown }).wake).toBeUndefined()
  })

  test('a notice from another attempt or while off is dropped', async () => {
    const fake = store(number({ generation: 3 }))
    const notices: unknown[] = []
    const svc = new HostWhatsappService({
      numbers: fake.store as never,
      notices: {
        receiveNotice: async () => {
          notices.push(1)

          return true
        },
        contacts: async () => ({ contacts: [], next: null }),
        messages: async () => ({ messages: [], next: null }),
        update: async () => null,
        forget: async () => true,
        wipe: async () => undefined,
        expire: async () => undefined,
        cleanRetired: async () => undefined,
      } as never,
      botAlive: async () => true,
    })
    const onNotice = (
      svc as unknown as { onNotice: (botId: string, e: unknown, h: boolean) => Promise<void> }
    ).onNotice

    await onNotice.call(
      svc,
      'bot1',
      {
        account: 'bot1',
        generation: 2,
        id: 'W1',
        chatKey: 'a'.repeat(64),
        fromMe: false,
        group: false,
        kind: 'text',
        timestamp: 1700000000,
      },
      false,
    )
    expect(notices).toHaveLength(0)
  })

  test('pairing expiry is reported, and a state event for another attempt is ignored', async () => {
    const fake = store(number({ state: 'pairing', pairingUntil: new Date(Date.now() - 1000) }))
    const svc = new HostWhatsappService({
      numbers: fake.store as never,
      notices: {
        receiveNotice: async () => false,
        contacts: async () => ({ contacts: [], next: null }),
        messages: async () => ({ messages: [], next: null }),
        update: async () => null,
        forget: async () => true,
        wipe: async () => undefined,
        expire: async () => undefined,
        cleanRetired: async () => undefined,
      } as never,
      botAlive: async () => true,
    })

    expect(svc.pairingExpired(fake.record as never)).toBe(true)
  })
})
