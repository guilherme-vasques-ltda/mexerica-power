// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { describe, expect, test } from 'bun:test'

import { Accounts, toIncoming, type SocketLike } from './accounts'
import { MediaCache, mediaOf, uploadUrlOf } from './media'
import { encodeFrame, FEATURES, ProtocolError } from './protocol'
import { Bridge, handshakeProof, type Connection } from './server'
import { SessionKeys } from './session'
import { codec } from './whatsapp'

const AUDIO = new Uint8Array([1, 2, 3, 4])
const UPLOAD = 'https://uploads.example.test/in/abc?signature=1'

class MediaSocket implements SocketLike {
  listeners = new Map<string, Array<(payload: any) => void>>()
  downloads: unknown[] = []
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
  async logout() {}
  end() {}
  async sendMessage() {
    return { key: { id: 'SENT1' } }
  }
  async downloadMedia(message: unknown, maxBytes: number) {
    this.downloads.push(message)
    if (AUDIO.length > maxBytes) throw new ProtocolError('media_too_large', 'media too large')

    return AUDIO
  }
}

const rpc = async (method: string, params: any) =>
  method === 'auth.read'
    ? { values: Object.fromEntries(params.keys.map((k: string) => [k, null])) }
    : {}

function harness() {
  const sockets: MediaSocket[] = []
  const events: Array<[string, any]> = []
  const puts: Array<{ url: string; body: unknown; type: string | null }> = []
  const accounts = new Accounts(
    async () => {
      const socket = new MediaSocket()

      sockets.push(socket)

      return socket
    },
    (account) => new SessionKeys(account, rpc, codec),
    (event, payload) => events.push([event, payload]),
    new MediaCache(),
    async (url, init) => {
      puts.push({ url, body: init.body, type: new Headers(init.headers).get('Content-Type') })

      return new Response(null, { status: 200 })
    },
  )
  const open = async () => {
    await accounts.start('bot_1', 1)
    const socket = sockets[0]!

    socket.fire('connection.update', { connection: 'open' })

    return socket
  }
  const receive = (socket: MediaSocket, id: string, message: Record<string, unknown>) =>
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: '5511888880000@s.whatsapp.net', id, fromMe: false },
          messageTimestamp: 1764936000,
          message,
        },
      ],
    })
  const upload = (id: string, extra: Record<string, unknown> = {}) =>
    accounts.uploadMedia({
      account: 'bot_1',
      generation: 1,
      id,
      uploadUrl: UPLOAD,
      maxBytes: 4096,
      ...extra,
    })

  return { accounts, sockets, events, puts, open, receive, upload }
}

const voiceNote = {
  audioMessage: { seconds: 42, fileLength: 2048, mimetype: 'audio/ogg; codecs=opus', ptt: true },
}
const video = {
  videoMessage: {
    seconds: { toNumber: () => 61.2 },
    fileLength: { toNumber: () => 900 },
    mimetype: 'video/mp4',
  },
}

describe('media metadata', () => {
  test('a voice note and a video carry type, seconds, size and mime; the message stays "other"', () => {
    expect(mediaOf(voiceNote)).toEqual({
      type: 'audio',
      seconds: 42,
      bytes: 2048,
      mimetype: 'audio/ogg; codecs=opus',
    })
    expect(mediaOf(video)).toEqual({
      type: 'video',
      seconds: 62,
      bytes: 900,
      mimetype: 'video/mp4',
    })
    expect(
      toIncoming('a', {
        key: { remoteJid: '5511@s.whatsapp.net', id: 'V1' },
        message: { ephemeralMessage: { message: voiceNote } },
      }),
    ).toMatchObject({ kind: 'other', media: { type: 'audio', seconds: 42 } })
  })

  test('images, documents and text are not media for transcription', () => {
    expect(mediaOf({ imageMessage: {} })).toBeUndefined()
    expect(mediaOf({ documentMessage: { mimetype: 'audio/mpeg' } })).toBeUndefined()
    expect(
      toIncoming('a', {
        key: { remoteJid: '5511@s.whatsapp.net', id: 'T1' },
        message: { conversation: 'oi' },
      }),
    ).not.toHaveProperty('media')
  })

  test('malformed fields read as zero, never as a lie the server trusts', () => {
    expect(mediaOf({ audioMessage: { seconds: 'x', fileLength: -1, mimetype: 7 } })).toEqual({
      type: 'audio',
      seconds: 0,
      bytes: 0,
      mimetype: '',
    })
  })
})

describe('media upload', () => {
  test('nothing is kept or downloadable until the server allows that type', async () => {
    const { open, receive, upload, sockets, puts, events } = harness()
    const socket = await open()

    receive(socket, 'A1', voiceNote)
    expect(events.at(-1)?.[1]).toMatchObject({ id: 'A1', media: { type: 'audio' } })
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
    expect(sockets[0]!.downloads).toEqual([])
    expect(puts).toEqual([])
  })

  test('an allowed audio is downloaded in memory and PUT once to the signed address', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    expect(accounts.media('bot_1', 1, ['audio'])).toEqual({ types: ['audio'] })
    receive(socket, 'A1', voiceNote)
    expect(await upload('A1')).toEqual({ bytes: 4 })
    expect(puts).toEqual([{ url: UPLOAD, body: AUDIO, type: 'audio/ogg; codecs=opus' }])
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
  })

  test('audio only: a video never leaves; video only: an audio never leaves', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'])
    receive(socket, 'V1', video)
    await expect(upload('V1')).rejects.toMatchObject({ code: 'media_gone' })
    accounts.media('bot_1', 1, ['video'])
    receive(socket, 'A2', voiceNote)
    await expect(upload('A2')).rejects.toMatchObject({ code: 'media_gone' })
    expect(puts).toEqual([])
  })

  test('turning a type off forgets what was kept of it', async () => {
    const { accounts, open, receive, upload } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio', 'video'])
    receive(socket, 'A1', voiceNote)
    receive(socket, 'V1', video)
    accounts.media('bot_1', 1, ['video'])
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
    expect(await upload('V1')).toEqual({ bytes: 4 })
    accounts.media('bot_1', 1, [])
    receive(socket, 'V2', video)
    await expect(upload('V2')).rejects.toMatchObject({ code: 'media_gone' })
  })

  test('another attempt, a stop, a declared size over the limit or a bad address is refused', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'])
    receive(socket, 'A1', voiceNote)
    await expect(upload('A1', { generation: 2 })).rejects.toMatchObject({ code: 'stale' })
    await expect(upload('A1', { maxBytes: 1024 })).rejects.toMatchObject({ code: 'media_too_large' })
    receive(socket, 'A2', voiceNote)
    for (const uploadUrl of [
      'http://uploads.example.test/x',
      'https://u:p@uploads.example.test/x',
      'nope',
      7,
    ]) {
      await expect(upload('A2', { uploadUrl })).rejects.toMatchObject({ code: 'bad_request' })
    }
    receive(socket, 'A3', voiceNote)
    await accounts.stop('bot_1', 1)
    await expect(upload('A3')).rejects.toMatchObject({ code: 'not_started' })
    expect(puts).toEqual([])
  })

  test('a media too large to download stops before anything is sent', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'])
    receive(socket, 'A1', { audioMessage: { seconds: 1, fileLength: 1, mimetype: 'audio/ogg' } })
    await expect(upload('A1', { maxBytes: 2 })).rejects.toMatchObject({ code: 'media_too_large' })
    expect(puts).toEqual([])
  })

  test('the media list accepts only audio and video', async () => {
    const { accounts, open } = harness()

    await open()
    expect(() => accounts.media('bot_1', 1, ['image'])).toThrow('invalid media')
    expect(() => accounts.media('bot_1', 1, 'audio')).toThrow('invalid media')
  })

  test('the cache keeps a bounded number of media for a short time', () => {
    let now = 0
    const cache = new MediaCache(() => now, 2, 1000)
    const media = { type: 'audio' as const, seconds: 1, bytes: 1, mimetype: '' }

    for (const id of ['1', '2', '3'])
      cache.put({ account: 'a', generation: 0, id, message: {}, media })
    expect(cache.take('a', '1')).toBeUndefined()
    now = 2000
    expect(cache.take('a', '2')).toBeUndefined()
    expect(cache.count()).toBe(1)
  })

  test('an upload address is https without credentials', () => {
    expect(uploadUrlOf(UPLOAD).host).toBe('uploads.example.test')
    expect(() => uploadUrlOf('ftp://x/y')).toThrow('invalid upload url')
  })
})

test('the hello answer announces media upload', () => {
  const out: string[] = []
  const connection: Connection = { write: (d) => out.push(d), close: () => {} }
  const bridge = new Bridge('x'.repeat(40), async () => new MediaSocket(), codec)
  const feed = bridge.open(connection)

  feed(
    new TextEncoder().encode(
      encodeFrame({ t: 'req', id: 1, m: 'hello', p: { client: 'c'.repeat(64), protocol: 2 } }),
    ),
  )
  expect(JSON.parse(out[0]!).r.features).toEqual([...FEATURES])
  expect(handshakeProof).toBeDefined()
})
