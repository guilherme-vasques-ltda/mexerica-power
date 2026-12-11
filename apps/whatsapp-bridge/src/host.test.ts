// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { mkdtempSync, readdirSync } from 'node:fs'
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

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))
const bytes = (text: string) => new TextEncoder().encode(text)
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

  return { bridge, feed, frames, root, inbox }
}

describe('host bridge', () => {
  test('a command answers and a received message is an event, with no hello', async () => {
    const socket = new FakeSocket()
    const { feed, frames } = host(socket)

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
    await tick()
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
    await tick()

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
    await tick()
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
    await tick()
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
    await tick()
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
    await tick()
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
    await tick()
    const out = frames().find((frame) => frame.t === 'res' && frame.id === 7)
    const after = frames().find((frame) => frame.t === 'res' && frame.id === 8)

    expect(out?.t === 'res' && out.ok).toBe(true)
    expect(after?.t === 'res' && !after.ok && after.e.code).toBe('unknown_chat')
  })

  test('the session stays in the local store and a clear removes it', async () => {
    const socket = new FakeSocket()
    const { feed, root } = host(socket)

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
    await tick()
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
})
