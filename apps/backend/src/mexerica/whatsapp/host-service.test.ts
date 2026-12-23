// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { FORGET_FEATURE, HostWhatsappService } from './host-service'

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
  const updates: Record<string, unknown>[] = []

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
      ensure: async () => record!,
      update: async () => record,
      setChoices: async () => record,
    },
  }
}

describe('host whatsapp service (MEP-397)', () => {
  test('a notice event becomes a notice with no text, and a history event never wakes', async () => {
    const fake = store(number())
    const notices: { notice: unknown; options: unknown }[] = []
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
  test('the bot computer is told to delete what was deleted here, and told again if it fails', async () => {
    const fake = store(number({ retentionDays: 7 }))
    const asked: [string, unknown][] = []
    let time = 1_800_000_000_000
    const chat = { chatKey: 'a'.repeat(64), keep: ['W2'], keepChat: true }
    let pending = [{ id: 'n1', at: new Date(time - 90_500), ...chat }]
    const chatKey = 'c'.repeat(64)
    let transcripts = [
      { chatKey, waId: 'T1' },
      { chatKey, waId: 'GONE' },
    ]
    let fails = true
    let features = new Set<string>()
    const svc = new HostWhatsappService({
      numbers: fake.store as never,
      notices: {
        forgotten: async () => pending,
        forgottenThere: async (_botId: string, id: string) => {
          pending = pending.filter((chat) => chat.id !== id)
        },
        forgottenTranscripts: async () => transcripts,
        transcriptForgottenThere: async (_botId: string, { waId }: { waId: string }) => {
          transcripts = transcripts.filter((transcript) => transcript.waId !== waId)
        },
        chatKeys: async () => ['b'.repeat(64)],
      } as never,
      botAlive: async () => true,
      now: () => new Date(time),
    })

    svc.clientFor = async () =>
      ({
        features,
        request: async (method: string, params: unknown) => {
          asked.push([method, params])
          if (fails) throw new Error('away')
          if ((params as { chatKey?: string }).chatKey === 'STUCK')
            throw Object.assign(new Error('no'), { code: 'internal' })
          if ((params as { id?: string }).id === 'STUCK')
            throw Object.assign(new Error('no'), { code: 'internal' })
          if ((params as { id?: string }).id === 'GONE')
            throw Object.assign(new Error('no'), { code: 'unknown_message' })

          return {}
        },
      }) as never
    // An older bridge is not asked, and nothing is settled.
    await svc.tidy('bot1')
    expect(asked).toEqual([])
    features = new Set([FORGET_FEATURE])
    await expect(svc.tidy('bot1')).rejects.toThrow('away')
    expect(pending).toHaveLength(1)
    fails = false
    asked.length = 0
    await svc.tidy('bot1')
    const at = { account: 'bot1', generation: 2 }

    expect(asked).toEqual([
      ['inbox.forget', { ...at, ...chat, ago: 90.5 }],
      ['inbox.keepTranscript', { ...at, chatKey, id: 'T1', text: null }],
      ['inbox.keepTranscript', { ...at, chatKey, id: 'GONE', text: null }],
      [
        'inbox.expire',
        {
          ...at,
          before: 1_800_000_000 - 7 * 86_400,
          now: 1_800_000_000,
          keepChats: ['b'.repeat(64)],
        },
      ],
    ])
    expect(pending).toEqual([])
    expect(transcripts).toEqual([])
    // Going through everything kept is not repeated on every sweep.
    time += 10 * 60_000
    await svc.tidy('bot1')
    expect(asked).toHaveLength(4)
    time += 6 * 60 * 60_000
    await svc.tidy('bot1')
    expect(asked).toHaveLength(5)
    // One the computer could not delete stays noted, and the next one is still asked.
    pending = ['STUCK', 'FINE'].map((id) => ({ id, at: new Date(time), ...chat, chatKey: id }))
    await svc.tidy('bot1')
    expect(pending.map(({ id }) => id)).toEqual(['STUCK'])
    // The same for a transcript, which does not hold the messages past the retention either.
    pending = []
    transcripts = ['STUCK', 'T2'].map((waId) => ({ chatKey, waId }))
    asked.length = 0
    time += 6 * 60 * 60_000
    await svc.tidy('bot1')
    expect(transcripts).toEqual([{ chatKey, waId: 'STUCK' }])
    expect(asked.map(([method]) => method)).toEqual([
      'inbox.keepTranscript',
      'inbox.keepTranscript',
      'inbox.expire',
    ])
  })

  test('unlinking tells apart what WhatsApp did not confirm and what stayed on the computer', async () => {
    const fake = store(number())
    const svc = new HostWhatsappService({
      numbers: { ...fake.store, updateIf: async () => null } as never,
      notices: {} as never,
      botAlive: async () => true,
    })
    const asked: string[] = []
    let code: string | undefined

    svc.clientFor = async () =>
      ({
        request: async (method: string) => {
          asked.push(method)
          if (code && method === 'account.logout') throw Object.assign(new Error('no'), { code })

          return {}
        },
      }) as never
    expect(await svc.disconnect(fake.record as never, false)).toEqual({ unlinked: true })
    code = 'content_left'
    expect(await svc.disconnect(fake.record as never, false)).toEqual({
      unlinked: true,
      contentLeft: true,
    })
    expect(asked).toEqual(['account.logout', 'account.logout'])
    code = 'not_connected'
    expect(await svc.disconnect(fake.record as never, false)).toEqual({ unlinked: false })
    expect(asked.at(-1)).toBe('account.stop')
  })

  test('while the owner picked no time to keep messages, nothing is deleted for its age', async () => {
    const fake = store(number())
    const expired: unknown[] = []
    const asked: string[] = []
    const svc = new HostWhatsappService({
      numbers: fake.store as never,
      notices: {
        forgotten: async () => [],
        forgottenTranscripts: async () => [],
        cleanRetired: async () => undefined,
        expire: async (...args: unknown[]) => {
          expired.push(args)
        },
      } as never,
      botAlive: async () => true,
    })

    svc.clientFor = async () =>
      ({
        features: new Set([FORGET_FEATURE]),
        request: async (method: string) => {
          asked.push(method)

          return {}
        },
      }) as never
    await svc.sweep()
    expect(expired).toEqual([])
    expect(asked).not.toContain('inbox.expire')
  })
})
