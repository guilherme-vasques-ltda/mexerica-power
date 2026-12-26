// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { HostBridge } from './host-server'
import { encodeFrame, FrameReader } from './protocol'
import { fileSessionStore } from './session-store'
import { chatKeyOf, LocalInbox } from './local-inbox'
import { SessionKeys } from './session'
import { codec } from './whatsapp'

import type { SocketLike } from './accounts'
import type { IncomingMessage } from './protocol'

class FakeSocket implements SocketLike {
  listeners = new Map<string, Array<(payload: any) => void>>()
  sent: Array<{ jid: string; text: string }> = []
  creds: any
  ev = {
    on: (event: string, listener: (payload: any) => void) => {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
    },
  }
  fire(event: string, payload: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(payload)
  }
  async requestPairingCode() {
    return 'ABCD1234'
  }
  logout = async () => undefined
  end = async () => undefined
  async sendMessage(jid: string, content: { text: string }) {
    this.sent.push({ jid, text: content.text })

    return { key: { id: 'SENT1' } }
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 50))
const bytes = (text: string) => new TextEncoder().encode(text)
const waitFor = async (ready: () => boolean) => {
  for (let tries = 0; !ready(); tries++) {
    if (tries === 300) throw new Error('no answer')
    await tick()
  }
}
const NOTICE_KEY = Buffer.alloc(32, 7)

function host(socket: FakeSocket) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-host-'))
  const out: string[] = []
  const inbox = new LocalInbox(fileSessionStore(join(root, 'inbox')), NOTICE_KEY)
  const bridge = new HostBridge(async () => socket, codec, fileSessionStore(root), inbox)
  const feed = bridge.open({
    write: (data) => out.push(data),
    close: () => undefined,
  })
  const reader = new FrameReader()
  const frames = () => out.flatMap((line) => reader.push(bytes(line)))

  const answered = (...ids: number[]) =>
    waitFor(() => {
      const seen = frames()

      return ids.every((id) => seen.some((frame) => frame.t === 'res' && frame.id === id))
    })

  return { bridge, feed, frames, answered, root, inbox }
}

describe('host bridge', () => {
  test('a draft survives a restart only for its chat, attempt and lifetime', async () => {
    const socket = new FakeSocket()
    const { inbox, root, feed, frames, answered } = host(socket)
    const account = 'bot_1'
    const generation = 1
    const chat = 'group@g.us'
    const { chatKey } = await inbox.keep({
      account,
      generation,
      chat,
      id: 'A',
      group: true,
      sender: 'participant',
      fromMe: false,
      timestamp: Date.now() / 1000,
      kind: 'text',
      text: 'question',
    })
    const id = 'f'.repeat(24)
    const expiresAt = Date.now() + 60_000
    const p = { account, generation, id, chatKey, expiresAt }

    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 1,
          m: 'inbox.draft',
          p: { ...p, action: 'write', text: 'answer' },
        }),
      ),
    )
    await answered(1)
    expect(frames().find((frame) => frame.t === 'res')).toMatchObject({ ok: true })
    expect(socket.sent).toEqual([])
    const store = fileSessionStore(join(root, 'inbox'))
    const recovered = new LocalInbox(store, NOTICE_KEY)
    const read = { ...p, action: 'read' }

    await recovered.drafts.restore(account, generation)
    expect(await recovered.drafts.access(account, generation, read)).toBe('answer')
    expect(await recovered.drafts.access(account, 2, read)).toBeUndefined()
    expect(
      await recovered.drafts.access(account, generation, { ...read, chatKey: '0'.repeat(64) }),
    ).toBeUndefined()
    await recovered.drafts.access(account, generation, { ...p, action: 'delete' })
    expect(await inbox.drafts.access(account, generation, read)).toBeUndefined()
    const expired = `draft:${chatKey}:${id}:${Date.now() - 1}`

    await store.write(account, generation, { [expired]: JSON.stringify({ text: 'old' }) })
    await new LocalInbox(store, NOTICE_KEY).drafts.restore(account, generation)
    expect(await store.list(account, generation)).not.toContain(expired)
    await inbox.clear(account, generation)
  })

  test('a command answers and a received message is an event, with no hello', async () => {
    const socket = new FakeSocket()
    const { feed, frames, answered } = host(socket)

    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 1,
          m: 'account.start',
          p: { account: 'bot_1', generation: 1 },
        }),
      ),
    )
    await answered(1)
    socket.fire('creds.update', {})
    socket.fire('connection.update', { connection: 'open', isNewLogin: false })
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: '55118888888@s.whatsapp.net', id: 'MSG1', fromMe: false },
          pushName: 'Ana',
          messageTimestamp: 1700000000,
          message: { conversation: 'olá' },
        },
      ],
    })
    await waitFor(() =>
      frames().some((frame) => frame.t === 'evt' && frame.e === 'message.received'),
    )

    const seen = frames()
    const answer = seen.find((frame) => frame.t === 'res' && frame.id === 1)
    const event = seen.find((frame) => frame.t === 'evt' && frame.e === 'message.received')

    const notice = event?.t === 'evt' ? (event.p as Record<string, unknown>) : {}
    const chatKey = chatKeyOf(NOTICE_KEY, '55118888888@s.whatsapp.net')

    expect(answer?.t === 'res' && answer.ok).toBe(true)
    expect(notice.chatKey).toBe(chatKey)
    expect(JSON.stringify(notice)).not.toContain('olá')
    expect(JSON.stringify(notice)).not.toContain('5511')
    expect(JSON.stringify(notice)).not.toContain('Ana')
    expect(Object.keys(notice).sort()).toEqual(
      ['account', 'chatKey', 'fromMe', 'generation', 'group', 'id', 'kind', 'timestamp'].sort(),
    )

    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 2,
          m: 'message.replyTo',
          p: { account: 'bot_1', generation: 1, chatKey, text: 'oi' },
        }),
      ),
    )
    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 3,
          m: 'message.replyTo',
          p: { account: 'bot_1', generation: 1, chatKey: 'f'.repeat(64), text: 'oi' },
        }),
      ),
    )
    feed(bytes(encodeFrame({ t: 'req', id: 4, m: 'message.send', p: {} })))
    await answered(2, 3, 4)
    const all = frames()
    const reply = all.find((frame) => frame.t === 'res' && frame.id === 2)
    const unknown = all.find((frame) => frame.t === 'res' && frame.id === 3)
    const raw = all.find((frame) => frame.t === 'res' && frame.id === 4)

    expect(reply?.t === 'res' && reply.ok).toBe(true)
    expect(socket.sent).toEqual([{ jid: '55118888888@s.whatsapp.net', text: 'oi' }])
    expect(unknown?.t === 'res' && !unknown.ok && unknown.e.code).toBe('unknown_chat')
    expect(raw?.t === 'res' && !raw.ok && raw.e.code).toBe('unknown_method')

    // Content is read back only when asked, by chat key and WhatsApp id.
    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 5,
          m: 'inbox.keepSent',
          p: { account: 'bot_1', generation: 1, chatKey, id: 'SENT1', text: 'oi', at: 1700000001 },
        }),
      ),
    )
    await answered(5)
    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 6,
          m: 'inbox.read',
          p: { account: 'bot_1', generation: 1, chatKey, ids: ['MSG1', 'SENT1', 'NOPE'] },
        }),
      ),
    )
    await answered(6)
    const read = frames().find((frame) => frame.t === 'res' && frame.id === 6)
    const items =
      read?.t === 'res' && read.ok
        ? (read.r as { items: Array<Record<string, unknown> | null> }).items
        : []

    expect(items[0]?.text).toBe('olá')
    expect(items[0]?.pushName).toBe('Ana')
    expect(items[1]).toMatchObject({ text: 'oi', fromMe: true })
    expect(items[2]).toBeNull()

    // Disconnecting unlinks and forgets the kept content of that attempt.
    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 7,
          m: 'account.logout',
          p: { account: 'bot_1', generation: 1 },
        }),
      ),
    )
    await answered(7)
    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 8,
          m: 'inbox.read',
          p: { account: 'bot_1', generation: 1, chatKey, ids: ['MSG1'] },
        }),
      ),
    )
    await answered(8)
    const out = frames().find((frame) => frame.t === 'res' && frame.id === 7)
    const after = frames().find((frame) => frame.t === 'res' && frame.id === 8)

    expect(out?.t === 'res' && out.ok).toBe(true)
    expect(after?.t === 'res' && !after.ok && after.e.code).toBe('unknown_chat')
  })

  test('a forgotten chat keeps only what came after, and old messages go with their transcripts', async () => {
    const { feed, frames, answered, inbox, root } = host(new FakeSocket())
    const store = fileSessionStore(join(root, 'inbox'))
    const now = Math.floor(Date.now() / 1000)
    const chat = '55118888888@s.whatsapp.net'
    const other = '55117777777@s.whatsapp.net'
    const message = (id: string, over: Partial<IncomingMessage> = {}): IncomingMessage => ({
      account: 'bot_1',
      generation: 1,
      id,
      chat,
      sender: chat,
      fromMe: false,
      group: false,
      kind: 'text',
      text: id,
      timestamp: now - 100 * 86_400,
      ...over,
    })
    let id = 0
    const ask = async (m: string, p: Record<string, unknown>) => {
      const mine = ++id

      feed(
        bytes(encodeFrame({ t: 'req', id: mine, m, p: { account: 'bot_1', generation: 1, ...p } })),
      )
      await answered(mine)
      const answer = frames().find((frame) => frame.t === 'res' && frame.id === mine)

      return answer?.t === 'res' && (answer.ok ? 'ok' : answer.e.code)
    }
    const left = async () => (await store.list('bot_1', 1)).sort()
    const key = chatKeyOf(NOTICE_KEY, chat)
    const otherKey = chatKeyOf(NOTICE_KEY, other)

    // Late but just arrived, and history: the same time, two ages.
    await inbox.keep(message('LATE'))
    await inbox.keep(message('OLD'), true)
    await inbox.keepTranscript('bot_1', 1, key, 'OLD', 'bom dia')
    await inbox.keep(message('THEIRS', { chat: other }))
    await store.write('bot_1', 1, {
      [`msg:${key}:BROKEN`]: 'not json',
      // Just sent, and kept while the clock here was 40 days late.
      [`msg:${key}:LATE_CLOCK`]: JSON.stringify({ timestamp: now, keptAt: now - 40 * 86_400 }),
    })
    expect(await ask('inbox.expire', { before: now - 30 * 86_400, keepChats: [] })).toBe('ok')
    expect(await left()).toEqual(
      [
        `chat:${key}`,
        `chat:${otherKey}`,
        `msg:${key}:BROKEN`,
        `msg:${key}:LATE`,
        `msg:${key}:LATE_CLOCK`,
        `msg:${otherKey}:THEIRS`,
      ].sort(),
    )

    await inbox.keep(message('AFTER'))
    const forget = { chatKey: key, ago: 0, keep: ['AFTER'], keepChat: true }

    expect(await ask('inbox.forget', forget)).toBe('ok')
    expect(await left()).toEqual(
      [`chat:${key}`, `chat:${otherKey}`, `msg:${key}:AFTER`, `msg:${otherKey}:THEIRS`].sort(),
    )
    // Forgotten a minute before the request: what arrived meanwhile stays, whatever its own time,
    // even when the server did not know of it yet.
    await inbox.keep(message('HANDED_OVER'), true)
    await inbox.keepTranscript('bot_1', 1, key, 'HANDED_OVER', 'bom dia')
    await store.write('bot_1', 1, {
      [`msg:${key}:BEFORE`]: JSON.stringify({ text: 'x', timestamp: now, keptAt: now - 120 }),
      [`transcript:${key}:BEFORE`]: 'x',
      [`transcript:${key}:ALONE`]: 'x',
    })
    const request = { chatKey: key, ago: 60, keep: [], keepChat: false }

    expect(await ask('inbox.forget', request)).toBe('ok')
    expect(await left()).toEqual(
      [
        `chat:${key}`,
        `chat:${otherKey}`,
        `msg:${key}:AFTER`,
        `msg:${key}:HANDED_OVER`,
        `msg:${otherKey}:THEIRS`,
        `transcript:${key}:HANDED_OVER`,
      ].sort(),
    )
    for (const _ of [1, 2]) expect(await ask('inbox.forget', { ...request, ago: 0 })).toBe('ok')
    expect(await left()).toEqual([`chat:${otherKey}`, `msg:${otherKey}:THEIRS`].sort())
    expect(await ask('inbox.forget', { chatKey: otherKey, ago: 0 })).toBe('bad_request')
    expect(await ask('inbox.forget', { chatKey: otherKey, keep: [] })).toBe('bad_request')
    expect(await ask('inbox.expire', {})).toBe('bad_request')
    expect(await left()).toHaveLength(2)

    // The address goes with the last message, unless the server still has the chat.
    const all = { before: now + 3600 }

    expect(await ask('inbox.expire', { ...all, keepChats: [otherKey] })).toBe('ok')
    expect(await left()).toEqual([`chat:${otherKey}`])
    expect(await ask('inbox.expire', { ...all, keepChats: [] })).toBe('ok')
    expect(await left()).toEqual([])
  })

  test('what earlier pairings left goes by the same rules, and a wrong date ages from now', async () => {
    const { feed, frames, answered, inbox, root } = host(new FakeSocket())
    const store = fileSessionStore(join(root, 'inbox'))
    const now = Math.floor(Date.now() / 1000)
    const DAY = 86_400
    const chat = '55118888888@s.whatsapp.net'
    const other = '55117777777@s.whatsapp.net'
    const key = chatKeyOf(NOTICE_KEY, chat)
    const otherKey = chatKeyOf(NOTICE_KEY, other)
    const keep = (generation: number, id: string, at: number, to = chat, account = 'bot_1') =>
      inbox.keep(
        {
          ...{ account, generation, id, chat: to, sender: to, fromMe: false, group: false },
          ...{ kind: 'text', text: id, timestamp: at },
        },
        true,
      )
    let id = 0
    const ask = async (m: string, p: Record<string, unknown>) => {
      const mine = ++id

      feed(
        bytes(encodeFrame({ t: 'req', id: mine, m, p: { account: 'bot_1', generation: 3, ...p } })),
      )
      await answered(mine)
      const answer = frames().find((frame) => frame.t === 'res' && frame.id === mine)

      return answer?.t === 'res' && answer.ok
    }
    const left = async (generation: number, account = 'bot_1') =>
      (await store.list(account, generation)).sort()

    await keep(1, 'OLD', now - 60 * DAY)
    await inbox.keepTranscript('bot_1', 1, key, 'OLD', 'bom dia')
    await keep(1, 'RECENT', now - DAY, other)
    await keep(3, 'NOW', now)
    await keep(3, 'FUTURE', now + 400 * DAY)
    // A later pairing and another bot are never touched.
    await keep(4, 'LATER', now - 60 * DAY)
    await keep(1, 'THEIRS', now - 60 * DAY, chat, 'bot_1x')

    const month = (at: number) => ({ before: at - 30 * DAY, now: at, keepChats: [key] })

    expect(await ask('inbox.expire', month(now))).toBe(true)
    expect(await left(1)).toEqual([`chat:${otherKey}`, `msg:${otherKey}:RECENT`].sort())
    expect(await left(3)).toEqual([`chat:${key}`, `msg:${key}:FUTURE`, `msg:${key}:NOW`].sort())
    const [future] = await inbox.read('bot_1', 3, key, ['FUTURE'])

    expect(future).toMatchObject({ text: 'FUTURE', timestamp: now + 400 * DAY })
    expect(await ask('inbox.expire', month(now + 29 * DAY))).toBe(true)
    expect(await left(3)).toHaveLength(3)
    expect(await ask('inbox.expire', month(now + 31 * DAY))).toBe(true)
    expect(await left(3)).toEqual([`chat:${key}`])

    // A chat deleted by the owner goes from the earlier pairing too, and only that chat.
    await keep(1, 'BEFORE', now)
    await keep(1, 'OTHER', now, other)
    const forget = { chatKey: key, ago: 0, keep: [], keepChat: false }

    expect(await ask('inbox.forget', forget)).toBe(true)
    expect(await left(1)).toEqual([`chat:${otherKey}`, `msg:${otherKey}:OTHER`].sort())
    expect(await left(3)).toEqual([])

    await inbox.eachAttempt('bot_1', 3, (attempt) => inbox.clear('bot_1', attempt))
    expect(await left(1)).toEqual([])
    expect(await left(4)).toEqual([`chat:${key}`, `msg:${key}:LATER`].sort())
    expect(await left(1, 'bot_1x')).toHaveLength(2)
  })

  test('an earlier pairing that cannot be read stops no other, and unlinking says something was left', async () => {
    const socket = new FakeSocket()
    const { feed, frames, answered, inbox, root } = host(socket)
    const store = fileSessionStore(join(root, 'inbox'))
    const now = Math.floor(Date.now() / 1000)
    const chat = '55118888888@s.whatsapp.net'
    const key = chatKeyOf(NOTICE_KEY, chat)
    const fill = async () => {
      for (const generation of [1, 3])
        await inbox.keep(
          {
            ...{ account: 'bot_1', generation, id: 'OLD', chat, sender: chat, fromMe: false },
            ...{ group: false, kind: 'text', text: 'x', timestamp: now - 60 * 86_400 },
          },
          true,
        )
    }
    let id = 0
    const ask = async (m: string, p: Record<string, unknown> = {}) => {
      const mine = ++id

      feed(
        bytes(encodeFrame({ t: 'req', id: mine, m, p: { account: 'bot_1', generation: 3, ...p } })),
      )
      await answered(mine)
      const answer = frames().find((frame) => frame.t === 'res' && frame.id === mine)

      return answer?.t === 'res' && (answer.ok ? 'ok' : answer.e.code)
    }
    const left = async () => [...(await store.list('bot_1', 1)), ...(await store.list('bot_1', 3))]

    await fill()
    // Where the folder of the second pairing would be there is a file.
    writeFileSync(join(root, 'inbox', 'bot_1#2'), 'x')
    const month = { before: now - 30 * 86_400, now, keepChats: [] }

    expect(await ask('inbox.expire', month)).toBe('internal')
    expect(await left()).toEqual([])
    await fill()
    expect(await ask('inbox.forget', { chatKey: key, ago: 0, keep: [] })).toBe('internal')
    expect(await left()).toEqual([])

    await fill()
    expect(await ask('account.start')).toBe('ok')
    socket.fire('connection.update', { connection: 'open' })
    await tick()
    expect(await ask('account.logout')).toBe('content_left')
    expect(await left()).toEqual([])
    expect(socket.sent).toEqual([])
  })

  test('the first message is kept even when the folder is being read at that moment', async () => {
    for (let round = 0; round < 30; round++) {
      const store = fileSessionStore(mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-host-')))

      await Promise.all([store.list('bot_1', 1), store.write('bot_1', 1, { a: '1' })])
      expect(await store.list('bot_1', 1)).toEqual(['a'])
    }
  })

  test('unlinking deletes what every pairing kept, and says so', async () => {
    const socket = new FakeSocket()
    const { feed, frames, answered, inbox, root } = host(socket)
    const store = fileSessionStore(join(root, 'inbox'))
    const chat = '55118888888@s.whatsapp.net'

    for (const generation of [1, 3])
      await inbox.keep({
        ...{ account: 'bot_1', generation, id: 'M', chat, sender: chat, fromMe: false },
        ...{ group: false, kind: 'text', text: 'x', timestamp: 1 },
      })
    const at = { account: 'bot_1', generation: 3 }

    feed(bytes(encodeFrame({ t: 'req', id: 1, m: 'account.start', p: at })))
    await answered(1)
    socket.fire('connection.update', { connection: 'open' })
    await tick()
    feed(bytes(encodeFrame({ t: 'req', id: 2, m: 'account.logout', p: at })))
    await answered(2)
    const answer = frames().find((frame) => frame.t === 'res' && frame.id === 2)

    expect(answer).toMatchObject({ ok: true, r: { cleared: true } })
    for (const generation of [1, 3]) expect(await store.list('bot_1', generation)).toEqual([])
    // A file that cannot be deleted is an error, and the others still go.
    await store.write('bot_1', 3, { a: '1', z: '1' })
    mkdirSync(join(root, 'inbox', 'bot_1#3', Buffer.from('m').toString('base64url')))
    await expect(store.clear('bot_1', 3)).rejects.toThrow()
    expect(await store.list('bot_1', 3)).toEqual(['m'])
  })

  test('the session stays in the local store and a clear removes it', async () => {
    const socket = new FakeSocket()
    const { feed, answered, root } = host(socket)

    feed(
      bytes(
        encodeFrame({
          t: 'req',
          id: 1,
          m: 'account.start',
          p: { account: 'bot_1', generation: 1 },
        }),
      ),
    )
    await answered(1)
    const keys = new SessionKeys(
      'bot_1',
      () => Promise.reject(new Error('rpc must not be called')),
      codec,
      1,
      fileSessionStore(root),
    )

    const loaded = await keys.loadCreds()

    expect(loaded).toBeDefined()
    await keys.saveCreds()
    const dir = join(root, 'bot_1#1')

    expect(readdirSync(dir).length).toBeGreaterThan(0)
    await keys.clear()
    expect(readdirSync(dir)).toEqual([])
  })

  test('a received audio is fetched by chat key and its transcript stays beside the message', async () => {
    const chat = '55118888888@s.whatsapp.net'
    const socket = Object.assign(new FakeSocket(), {
      downloadMedia: async () => new Uint8Array([1, 2, 3]),
    })
    const { feed, frames } = host(socket)
    let id = 0
    const seen: ReturnType<typeof frames> = []
    const until = async <T>(find: () => T | undefined): Promise<T> => {
      for (let tries = 0; tries < 300; tries++) {
        seen.push(...frames())
        const found = find()

        if (found !== undefined) return found
        await tick()
      }
      throw new Error('no answer')
    }
    const ask = (m: string, p: Record<string, unknown> = {}) => {
      const mine = ++id

      feed(
        bytes(encodeFrame({ t: 'req', id: mine, m, p: { account: 'bot_1', generation: 1, ...p } })),
      )

      return until(() =>
        seen.flatMap((frame) => (frame.t === 'res' && frame.id === mine ? [frame] : [])).at(0),
      )
    }
    const code = (answer: Awaited<ReturnType<typeof ask>>) => (answer.ok ? 'ok' : answer.e.code)
    const result = (answer: Awaited<ReturnType<typeof ask>>) =>
      (answer.ok ? answer.r : {}) as Record<string, unknown>

    expect(result(await ask('host.features')).features).toContain('inbox.transcript')
    await ask('account.start')
    socket.fire('connection.update', { connection: 'open' })
    await ask('account.media', { types: ['audio'], rev: 1 })
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: chat, id: 'AUDIO1', fromMe: false },
          messageTimestamp: 1700000000,
          message: {
            audioMessage: { seconds: 4, fileLength: 3, mimetype: 'audio/ogg', mediaKey: 'k' },
          },
        },
      ],
    })
    const notice = await until(() =>
      seen
        .flatMap((frame) => (frame.t === 'evt' && frame.e === 'message.received' ? [frame.p] : []))
        .at(0),
    )
    const chatKey = chatKeyOf(NOTICE_KEY, chat)

    // The notice says there is an audio, never its type nor the address.
    expect(notice).toMatchObject({ chatKey, media: { type: 'audio', seconds: 4, bytes: 3 } })
    expect(JSON.stringify(notice)).not.toContain('ogg')
    expect(JSON.stringify(notice)).not.toContain('5511')

    // The address is resolved here: one the server names is ignored.
    const media = { id: 'AUDIO1', maxBytes: 100 }

    expect(code(await ask('media.fetch', { ...media, chat }))).toBe('unknown_chat')
    const held = result(await ask('media.fetch', { ...media, chatKey, chat: chatKey }))

    expect(held.bytes).toBe(3)
    expect(code(await ask('media.drop', { token: held.token }))).toBe('ok')

    // An id whose file name no disk takes is a message not kept; the others still come.
    const page = await ask('inbox.read', { chatKey, ids: ['x'.repeat(128), 'AUDIO1'] })

    expect(result(page).items).toMatchObject([null, { media: { type: 'audio' } }])

    const keep = (p: Record<string, unknown>) => ask('inbox.keepTranscript', { chatKey, ...p })
    const read = async () =>
      (result(await ask('inbox.read', { chatKey, ids: ['AUDIO1'] })).items as unknown[])[0]

    expect(code(await keep({ id: 'AUDIO1', text: 'bom dia' }))).toBe('ok')
    expect(await read()).toMatchObject({ transcript: 'bom dia', media: { mimetype: 'audio/ogg' } })
    expect(code(await keep({ id: 'NOPE', text: 'x' }))).toBe('unknown_message')
    expect(code(await keep({ id: 'AUDIO1', text: 7 }))).toBe('bad_request')
    expect(code(await keep({ id: 'AUDIO1', text: 'x', chatKey: 'f'.repeat(64) }))).toBe(
      'unknown_chat',
    )
    expect(code(await keep({ id: 'AUDIO1', text: null }))).toBe('ok')
    expect(await read()).not.toHaveProperty('transcript')
  })
})
