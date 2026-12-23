// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

// The server's real host service and notices (Apache-2.0, apps/backend) against the real host
// bridge, with a database and a delayed line: what is kept once a computer that was off is back.
// It empties the database it is given, so it runs only when one is named for it.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'

import { HostBridge } from './host-server'
import { chatKeyOf, LocalInbox } from './local-inbox'
import { fileSessionStore } from './session-store'
import { codec } from './whatsapp'

import type { SocketLike } from './accounts'

const uri = process.env.WHATSAPP_RETENTION_MONGODB_URI
const DAY = 86_400_000
const NOTICE_KEY = Buffer.alloc(32, 7)
const CHATS = 60
const LAG_MS = 40
const OFF_MS = 8 * DAY + 3_600_000

// Named at run time: the server's files are typed under its own settings, not this package's.
const server = (file: string): Promise<any> => import(`../../backend/src/${file}`)

const who = (chat: number) => `55119${String(10_000_000 + chat)}@s.whatsapp.net`
const bytes = (text: string) => new TextEncoder().encode(text)

describe.skipIf(!uri)('what is kept when the bot computer comes back', () => {
  const root = mkdtempSync(join(tmpdir(), 'wa-retention-'))
  let lib: any
  let docs: any
  let notices: any

  beforeAll(async () => {
    process.env.MONGODB_URI = uri
    lib = await server('lib/db.ts')
    docs = await server('mexerica/whatsapp/inbox-docs.ts')
    notices = (await server('mexerica/whatsapp/host-inbox.ts')).hostInboxNoticeStore()
    await lib.connectDb()
    await lib.db().dropDatabase()
  })

  afterAll(async () => {
    setSystemTime()
    await lib.db().dropDatabase()
    await lib.closeDb()
    rmSync(root, { recursive: true, force: true })
  })

  /**
   * Off for 8 days, with an old message in every chat. `whileOff` is what the owner did meanwhile.
   * Then the sweep opens the line, and WhatsApp hands over three messages a chat as it runs.
   */
  async function comesBack(
    bot: string,
    retentionDays: number | undefined,
    whileOff: () => Promise<void> = async () => undefined,
  ) {
    const { HostWhatsappService } = await server('mexerica/whatsapp/host-service.ts')
    const { BridgeClient } = await server('mexerica/whatsapp/bridge-client.ts')
    const kept = fileSessionStore(join(root, 'inbox'))
    const listeners = new Map<string, Array<(payload: any) => void>>()
    const socket = {
      ev: {
        on: (e: string, l: (p: any) => void) => listeners.set(e, [...(listeners.get(e) ?? []), l]),
      },
      requestPairingCode: async () => 'ABCD1234',
      logout: async () => undefined,
      end: async () => undefined,
      sendMessage: async () => ({ key: { id: 'S' } }),
    } as unknown as SocketLike
    const fire = (e: string, p: unknown) => listeners.get(e)?.forEach((l) => l(p))
    const bridge = new HostBridge(
      async () => socket,
      codec,
      fileSessionStore(join(root, 'session')),
      new LocalInbox(kept, NOTICE_KEY),
    )
    const off = new Date(Date.now() - OFF_MS)
    const seconds = Math.floor(off.getTime() / 1000)

    setSystemTime(off)
    for (let chat = 0; chat < CHATS; chat++) {
      const chatKey = chatKeyOf(NOTICE_KEY, who(chat))
      const old = { text: 'old', timestamp: seconds, keptAt: seconds, fromMe: false }

      await kept.write(bot, 1, {
        [`chat:${chatKey}`]: who(chat),
        [`msg:${chatKey}:OLD${chat}`]: JSON.stringify(old),
      })
      await notices.receiveNotice(
        bot,
        {
          account: bot,
          generation: 1,
          id: `OLD${chat}`,
          chatKey,
          fromMe: false,
          group: false,
          kind: 'text',
          timestamp: seconds,
        },
        off,
        { generation: 1 },
      )
    }
    setSystemTime(new Date(off.getTime() + DAY))
    await whileOff()
    setSystemTime()

    const number = {
      botId: bot,
      teamId: 't',
      ownerId: 'o',
      state: 'connected',
      generation: 1,
      ...(retentionDays ? { retentionDays } : {}),
    }
    const service = new HostWhatsappService({
      numbers: {
        get: async () => number,
        async *all() {
          yield number
        },
      },
      notices,
      botAlive: async () => true,
    })
    const client = new BridgeClient({
      token: '',
      admit: async () => true,
      timeoutMs: 20_000,
      dial: async (hooks: { data(chunk: Uint8Array): void; close(): void }) => {
        const feed = bridge.open({
          write: (data) => void setTimeout(() => hooks.data(bytes(data)), LAG_MS),
          close: () => hooks.close(),
        })

        return {
          write: (data: string) => void setTimeout(() => feed(bytes(data)), LAG_MS),
          close: () => undefined,
        }
      },
    })
    const arriving: Promise<unknown>[] = []

    client.on('message.history', (e: unknown) => arriving.push(service.onNotice(bot, e, true)))
    let handedOver: Promise<void> | undefined

    service.clientFor = async () => {
      if (handedOver) return client
      await client.connect()
      await client.request('account.start', { account: bot, generation: 1 })
      handedOver = (async () => {
        await Bun.sleep(300)
        fire('connection.update', { connection: 'open' })
        for (let n = 0; n < CHATS * 3; n++) {
          const key = { remoteJid: who(n % CHATS), id: `NEW${n}`, fromMe: false }
          const messageTimestamp = Math.floor(
            (Date.now() - (6 - 2 * Math.floor(n / CHATS)) * DAY) / 1000,
          )

          fire('messages.upsert', {
            type: 'append',
            messages: [{ key, messageTimestamp, message: { conversation: 'new' } }],
          })
          await Bun.sleep(5)
        }
      })()

      return client
    }
    await service.sweep()
    await handedOver
    // Until the last one is kept and its notice crosses the line; a lost one shows in the counts.
    for (let waited = 0; arriving.length < CHATS * 3 && waited < 30_000; waited += 50)
      await Bun.sleep(50)
    await Promise.all(arriving)
    const ids = (await kept.list(bot, 1))
      .filter((name) => name.startsWith('msg:'))
      .map((name) => name.split(':')[2]!)
    const shown = (await docs.inboxMessages().find({ botId: bot }).toArray()).map(
      (m: any) => m.waId,
    )

    client.close()

    return {
      shown: shown.filter((id: string) => id.startsWith('NEW')).length,
      withoutText: shown.filter((id: string) => id.startsWith('NEW') && !ids.includes(id)),
      old: ids.filter((id) => id.startsWith('OLD')).length,
      pending: (await notices.forgotten(bot)).length,
    }
  }

  const whole = { shown: CHATS * 3, withoutText: [], pending: 0 }

  test('off for longer than the retention: the old go, and no new message loses its text', async () => {
    expect(await comesBack('bot_retention', 7)).toEqual({ ...whole, old: 0 })
  }, 120_000)

  test('chats forgotten while it was off: the same', async () => {
    const forgetAll = async () => {
      for (const { id } of (await notices.contacts('bot_forgotten')).contacts)
        await notices.forget('bot_forgotten', id)
    }

    expect(await comesBack('bot_forgotten', undefined, forgetAll)).toEqual({ ...whole, old: 0 })
  }, 120_000)

  test('no retention picked, and nothing forgotten: the old stay too', async () => {
    expect(await comesBack('bot_unpicked', undefined)).toEqual({ ...whole, old: CHATS })
  }, 120_000)
})
