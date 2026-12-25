// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { describe, expect, test } from 'bun:test'

import { Accounts, toIncoming, type SocketLike } from './accounts'
import {
  documentName,
  MAX_NAME_LENGTH,
  MAX_UPLOADS,
  MediaCache,
  mediaOf,
  uploadUrlOf,
} from './media'
import { encodeFrame, ProtocolError } from './protocol'
import { Bridge, handshakeProof, type Connection } from './server'
import { SessionKeys } from './session'
import { codec } from './whatsapp'

const AUDIO = new Uint8Array([1, 2, 3, 4])
const UPLOAD = 'https://uploads.example.test/in/abc?signature=1'
const CHAT = '5511888880000@s.whatsapp.net'
const OTHER_CHAT = '5511777770000@s.whatsapp.net'

class MediaSocket implements SocketLike {
  listeners = new Map<string, Array<(payload: any) => void>>()
  downloads: unknown[] = []
  /** When set, a download waits for it; \`honour\` says whether it also stops on cancel. */
  gate?: { opened: Promise<void>; honour: boolean }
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
  async downloadMedia(message: unknown, maxBytes: number, signal: AbortSignal) {
    this.downloads.push(message)
    if (this.gate) {
      const { opened, honour } = this.gate
      await (honour
        ? Promise.race([
            opened,
            new Promise<never>((_, reject) =>
              signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
            ),
          ])
        : opened)
    }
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
  const receive = (
    socket: MediaSocket,
    id: string,
    message: Record<string, unknown>,
    chat = CHAT,
  ) =>
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: chat, id, fromMe: false },
          messageTimestamp: 1764936000,
          message,
        },
      ],
    })
  const upload = async (id: string, extra: Record<string, unknown> = {}) => {
    const { token } = await accounts.fetchMedia({
      account: 'bot_1',
      generation: 1,
      chat: CHAT,
      id,
      maxBytes: 4096,
      ...extra,
    })

    return accounts.sendMedia({
      account: 'bot_1',
      generation: 1,
      token,
      uploadUrl: UPLOAD,
      ...extra,
    })
  }

  return { accounts, sockets, events, puts, open, receive, upload }
}

const voiceNote = {
  audioMessage: { seconds: 42, fileLength: 2048, mimetype: 'audio/ogg; codecs=opus', ptt: true },
}
const photo = { imageMessage: { fileLength: 512, mimetype: 'image/jpeg' } }
const document = {
  documentMessage: { fileLength: 3000, mimetype: 'application/pdf', fileName: '/tmp/contrato.pdf' },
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

  test('a photo and a document carry type, size and mime; a document also its clean name', () => {
    expect(mediaOf(photo)).toEqual({
      type: 'image',
      seconds: 0,
      bytes: 512,
      mimetype: 'image/jpeg',
    })
    expect(mediaOf(document)).toEqual({
      type: 'document',
      seconds: 0,
      bytes: 3000,
      mimetype: 'application/pdf',
      name: 'contrato.pdf',
    })
    expect(mediaOf({ documentMessage: { mimetype: 'text/plain' } })).toEqual({
      type: 'document',
      seconds: 0,
      bytes: 0,
      mimetype: 'text/plain',
    })
  })

  test('a document with a caption is read as the document; caption and thumbnail never leave', () => {
    const incoming = toIncoming('a', {
      key: { remoteJid: '5511@s.whatsapp.net', id: 'D1' },
      message: {
        documentWithCaptionMessage: {
          message: {
            documentMessage: {
              ...document.documentMessage,
              caption: 'segredo',
              jpegThumbnail: 'x',
            },
          },
        },
      },
    })

    expect(incoming).toMatchObject({
      kind: 'other',
      media: { type: 'document', name: 'contrato.pdf' },
    })
    expect(JSON.stringify(incoming)).not.toContain('segredo')
    expect(
      JSON.stringify(
        toIncoming('a', {
          key: { remoteJid: '5511@s.whatsapp.net', id: 'I1' },
          message: { imageMessage: { ...photo.imageMessage, caption: 'segredo' } },
        }),
      ),
    ).not.toContain('segredo')
  })

  test('a document name loses its path, control characters and anything past the limit', () => {
    expect(documentName('../../etc/passwd')).toBe('passwd')
    expect(documentName('C:\\Users\\x\\nota.txt')).toBe('nota.txt')
    expect(documentName('rel\u0000at\u001fo\u202egpj.exe')).toBe('relatogpj.exe')
    expect(documentName('a'.repeat(500))).toHaveLength(MAX_NAME_LENGTH)
    expect(documentName('..')).toBeUndefined()
    expect(documentName('pasta/')).toBeUndefined()
    expect(documentName('   ')).toBeUndefined()
    expect(documentName(7)).toBeUndefined()
  })

  test('stickers, unknown parts and text are not media', () => {
    expect(mediaOf({ stickerMessage: { mimetype: 'image/webp', fileLength: 10 } })).toBeUndefined()
    expect(mediaOf({ contactMessage: { displayName: 'x' } })).toBeUndefined()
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

  test('a photo and a document go up only once their type is allowed', async () => {
    const { accounts, open, receive, upload, sockets, puts } = harness()
    const socket = await open()

    receive(socket, 'I1', photo)
    receive(socket, 'D1', document)
    accounts.media('bot_1', 1, ['audio', 'video'], 120)
    await expect(upload('I1')).rejects.toMatchObject({ code: 'media_gone' })
    accounts.media('bot_1', 1, ['image', 'document'], 121)
    receive(socket, 'I2', photo)
    receive(socket, 'D2', document)
    expect(await upload('I2')).toEqual({ bytes: 4 })
    expect(await upload('D2')).toEqual({ bytes: 4 })
    expect(puts).toHaveLength(2)
    expect(JSON.stringify(sockets[0]!.downloads)).not.toContain('contrato.pdf')
  })

  const viewOnce: Array<[string, Record<string, unknown>]> = [
    ['a photo in viewOnceMessageV2', { viewOnceMessageV2: { message: photo } }],
    [
      'a video in viewOnceMessage inside ephemeralMessage',
      { ephemeralMessage: { message: { viewOnceMessage: { message: video } } } },
    ],
    ['an audio flagged viewOnce', { audioMessage: { ...voiceNote.audioMessage, viewOnce: true } }],
    [
      'an audio in viewOnceMessageV2Extension',
      { viewOnceMessageV2Extension: { message: voiceNote } },
    ],
    [
      'a photo with an odd viewOnce flag',
      { imageMessage: { ...photo.imageMessage, viewOnce: 'yes' } },
    ],
    [
      'a document in viewOnceMessage inside documentWithCaptionMessage',
      { documentWithCaptionMessage: { message: { viewOnceMessage: { message: document } } } },
    ],
    [
      'a photo under more envelopes than are read',
      [1, 2, 3, 4, 5].reduce<Record<string, unknown>>(
        (message) => ({ ephemeralMessage: { message } }),
        photo,
      ),
    ],
  ]

  test.each(viewOnce)('%s is never announced nor kept', async (_, message) => {
    const { accounts, open, receive, upload, sockets, events } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio', 'video', 'image', 'document'], 130)
    receive(socket, 'O1', message)
    expect(events.at(-1)?.[1]).toMatchObject({ id: 'O1', kind: 'other' })
    expect(events.at(-1)?.[1]).not.toHaveProperty('media')
    await expect(upload('O1')).rejects.toMatchObject({ code: 'media_gone' })
    expect(sockets[0]!.downloads).toEqual([])
  })

  test('the same media without view-once is still announced and kept', async () => {
    const { accounts, open, receive, upload, events } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio', 'video', 'image', 'document'], 131)
    receive(socket, 'N1', { ephemeralMessage: { message: photo } })
    receive(socket, 'N2', { imageMessage: { ...photo.imageMessage, viewOnce: false } })
    expect(events.at(-2)?.[1]).toMatchObject({ id: 'N1', media: { type: 'image' } })
    expect(events.at(-1)?.[1]).toMatchObject({ id: 'N2', media: { type: 'image' } })
    expect(await upload('N1')).toEqual({ bytes: 4 })
    expect(await upload('N2')).toEqual({ bytes: 4 })
  })

  test('an allowed audio is downloaded in memory and PUT once to the signed address', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    expect(accounts.media('bot_1', 1, ['audio'], 101)).toEqual({ types: ['audio'], rev: 101 })
    receive(socket, 'A1', voiceNote)
    expect(await upload('A1')).toEqual({ bytes: 4 })
    expect(puts).toEqual([{ url: UPLOAD, body: AUDIO, type: 'audio/ogg; codecs=opus' }])
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
  })

  test('audio only: a video never leaves; video only: an audio never leaves', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'], 102)
    receive(socket, 'V1', video)
    await expect(upload('V1')).rejects.toMatchObject({ code: 'media_gone' })
    accounts.media('bot_1', 1, ['video'], 103)
    receive(socket, 'A2', voiceNote)
    await expect(upload('A2')).rejects.toMatchObject({ code: 'media_gone' })
    expect(puts).toEqual([])
  })

  test('turning a type off forgets what was kept of it', async () => {
    const { accounts, open, receive, upload } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio', 'video'], 104)
    receive(socket, 'A1', voiceNote)
    receive(socket, 'V1', video)
    accounts.media('bot_1', 1, ['video'], 105)
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
    expect(await upload('V1')).toEqual({ bytes: 4 })
    accounts.media('bot_1', 1, [], 106)
    receive(socket, 'V2', video)
    await expect(upload('V2')).rejects.toMatchObject({ code: 'media_gone' })
  })

  test('a choice older than the one applied changes nothing', async () => {
    const { accounts, open, receive, upload } = harness()
    const socket = await open()

    expect(() => accounts.media('bot_1', 1, ['audio'])).toThrow('revision required')
    expect(accounts.media('bot_1', 1, [], 5)).toEqual({ types: [], rev: 5 })
    expect(accounts.media('bot_1', 1, ['audio'], 4)).toEqual({ types: [], rev: 5 })
    receive(socket, 'A1', voiceNote)
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
    // The same revision may be sent again, but never with another list.
    expect(() => accounts.media('bot_1', 1, ['audio'], 5)).toThrow('another list')
    expect(accounts.media('bot_1', 1, [], 5)).toEqual({ types: [], rev: 5 })
    expect(accounts.media('bot_1', 1, ['audio'], 6)).toEqual({ types: ['audio'], rev: 6 })
    expect(accounts.media('bot_1', 1, ['video'], 3)).toEqual({ types: ['audio'], rev: 6 })
    expect(() => accounts.media('bot_1', 1, [], -1)).toThrow('invalid revision')
    expect(() => accounts.media('bot_1', 1, ['sticker'], 9)).toThrow('invalid media')
    expect(accounts.media('bot_1', 1, ['video'], 8)).toEqual({ types: ['video'], rev: 8 })
    expect(() => accounts.media('bot_1', 1, ['audio'])).toThrow('revision required')
    receive(socket, 'A2', voiceNote)
    await expect(upload('A2')).rejects.toMatchObject({ code: 'media_gone' })
    expect(() => accounts.media('bot_1', 1, [], '7')).toThrow('invalid revision')
  })

  test('the same choice is taken again after every number stops and starts', async () => {
    const { accounts, sockets, open, receive, upload } = harness()

    await open()
    accounts.media('bot_1', 1, ['audio'], 3)
    await accounts.stopAll()
    await accounts.start('bot_1', 1)
    const socket = sockets[1]!

    socket.fire('connection.update', { connection: 'open' })
    receive(socket, 'A1', voiceNote)
    await expect(upload('A1')).rejects.toMatchObject({ code: 'media_gone' })
    expect(accounts.media('bot_1', 1, ['audio'], 2)).toEqual({ types: [], rev: 3 })
    expect(() => accounts.media('bot_1', 1, ['video'], 3)).toThrow('another list')
    expect(accounts.media('bot_1', 1, ['audio'], 3)).toEqual({ types: ['audio'], rev: 3 })
    receive(socket, 'A2', voiceNote)
    await upload('A2')
  })

  test('another attempt, a stop, a declared size over the limit or a bad address is refused', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'], 108)
    receive(socket, 'A1', voiceNote)
    await expect(upload('A1', { generation: 2 })).rejects.toMatchObject({ code: 'stale' })
    await expect(upload('A1', { maxBytes: 1024 })).rejects.toMatchObject({
      code: 'media_too_large',
    })
    for (const [index, uploadUrl] of [
      'http://uploads.example.test/x',
      'https://u:p@uploads.example.test/x',
      'nope',
      7,
    ].entries()) {
      receive(socket, `U${index}`, voiceNote)
      await expect(upload(`U${index}`, { uploadUrl })).rejects.toMatchObject({
        code: 'bad_request',
      })
    }
    receive(socket, 'A3', voiceNote)
    await accounts.stop('bot_1', 1)
    await expect(upload('A3')).rejects.toMatchObject({ code: 'not_started' })
    expect(puts).toEqual([])
  })

  test('a number that is reconnecting keeps the media for a later try', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'], 1)
    receive(socket, 'A1', voiceNote)
    socket.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 428 } } },
    })
    await expect(upload('A1')).rejects.toMatchObject({ code: 'not_connected' })
    await expect(upload('A1')).rejects.toMatchObject({ code: 'not_connected' })
    expect(puts).toEqual([])
    await accounts.stop('bot_1', 1)
  })

  test("a downloaded media leaves only on the server's put; a drop or a revocation stops it", async () => {
    const { accounts, open, receive, puts } = harness()
    const socket = await open()
    const fetch = (id: string) =>
      accounts.fetchMedia({ account: 'bot_1', generation: 1, chat: CHAT, id, maxBytes: 4096 })
    const send = (token: string) =>
      accounts.sendMedia({ account: 'bot_1', generation: 1, token, uploadUrl: UPLOAD })

    accounts.media('bot_1', 1, ['audio'], 1)
    receive(socket, 'A1', voiceNote)
    receive(socket, 'A2', voiceNote)
    const dropped = await fetch('A1')

    expect(dropped.bytes).toBe(4)
    expect(puts).toEqual([])
    expect(accounts.dropMedia({ account: 'bot_1', generation: 1, token: dropped.token })).toEqual(
      {},
    )
    await expect(send(dropped.token)).rejects.toMatchObject({ code: 'media_gone' })
    const revoked = await fetch('A2')

    accounts.media('bot_1', 1, [], 2)
    await expect(send(revoked.token)).rejects.toMatchObject({ code: 'media_gone' })
    await expect(send('not-a-token')).rejects.toMatchObject({ code: 'media_gone' })
    expect(puts).toEqual([])
  })

  test('a media too large to download stops before anything is sent', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio'], 109)
    receive(socket, 'A1', { audioMessage: { seconds: 1, fileLength: 1, mimetype: 'audio/ogg' } })
    await expect(upload('A1', { maxBytes: 2 })).rejects.toMatchObject({ code: 'media_too_large' })
    expect(puts).toEqual([])
  })

  test('both media calls are refused without the attempt they belong to', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()

    expect(() => accounts.media('bot_1', undefined, ['audio'])).toThrow('generation required')
    accounts.media('bot_1', 1, ['audio'], 110)
    receive(socket, 'A1', voiceNote)
    await expect(upload('A1', { generation: undefined })).rejects.toMatchObject({
      code: 'bad_request',
    })
    expect(await upload('A1')).toEqual({ bytes: 4 })
    expect(puts).toHaveLength(1)
  })

  test('the media list accepts audio, video, image and document, and nothing else', async () => {
    const { accounts, open } = harness()

    await open()
    expect(accounts.media('bot_1', 1, ['audio', 'video', 'image', 'document'], 110)).toEqual({
      types: ['audio', 'video', 'image', 'document'],
      rev: 110,
    })
    expect(() => accounts.media('bot_1', 1, ['sticker'], 111)).toThrow('invalid media')
    expect(() => accounts.media('bot_1', 1, 'audio', 112)).toThrow('invalid media')
  })

  test('the cache keeps a bounded number of media for a short time', () => {
    let now = 0
    const cache = new MediaCache(() => now, 2, 1000)
    const media = { type: 'audio' as const, seconds: 1, bytes: 1, mimetype: '' }

    for (const id of ['1', '2', '3'])
      cache.put({ account: 'a', chat: CHAT, generation: 0, id, message: {}, media })
    expect(cache.take('a', CHAT, '1')).toBeUndefined()
    now = 2000
    expect(cache.take('a', CHAT, '2')).toBeUndefined()
    expect(cache.count()).toBe(1)
    cache.close()
  })

  test('expired media leave the cache on time, with no new message or request', async () => {
    let now = 0
    const cache = new MediaCache(() => now, 10, 20)
    const media = { type: 'audio' as const, seconds: 1, bytes: 1, mimetype: '' }

    cache.put({ account: 'a', chat: CHAT, generation: 0, id: '1', message: {}, media })
    now = 30
    await Bun.sleep(60)
    expect(cache.count()).toBe(0)
    cache.close()
  })

  test('the same message id in two chats are two media, and each upload names its chat', async () => {
    const { accounts, open, receive, upload, sockets } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['audio', 'video'], 112)
    receive(socket, 'X1', voiceNote, CHAT)
    receive(socket, 'X1', video, OTHER_CHAT)
    await expect(upload('X1', { chat: 'nope' })).rejects.toMatchObject({ code: 'bad_request' })
    await expect(upload('X1')).resolves.toEqual({ bytes: 4 })
    expect(sockets[0]!.downloads.at(-1)).toMatchObject({
      key: { remoteJid: CHAT },
      message: { audioMessage: {} },
    })
    await expect(upload('X1', { chat: OTHER_CHAT })).resolves.toEqual({ bytes: 4 })
    expect(sockets[0]!.downloads.at(-1)).toMatchObject({
      key: { remoteJid: OTHER_CHAT },
      message: { videoMessage: {} },
    })
  })

  test('only the key and the media part are kept, never caption or quoted text', async () => {
    const { accounts, open, receive, upload, sockets } = harness()
    const socket = await open()

    accounts.media('bot_1', 1, ['video'], 113)
    receive(socket, 'V1', {
      videoMessage: { ...video.videoMessage, caption: 'segredo', contextInfo: { quoted: 'x' } },
    })
    await upload('V1')
    expect(JSON.stringify(sockets[0]!.downloads)).not.toContain('segredo')
    expect(JSON.stringify(sockets[0]!.downloads)).not.toContain('quoted')
  })

  for (const honour of [true, false]) {
    test(`turning the option off or stopping mid-download sends nothing (download ${honour ? 'stops' : 'ignores the cancel'})`, async () => {
      for (const revoke of ['off', 'stop'] as const) {
        const { accounts, open, receive, upload, puts } = harness()
        const socket = await open()
        let release = () => {}

        socket.gate = { opened: new Promise<void>((resolve) => (release = resolve)), honour }
        accounts.media('bot_1', 1, ['audio'], 114)
        receive(socket, 'A1', voiceNote)
        const pending = upload('A1')

        await Bun.sleep(1)
        if (revoke === 'off') accounts.media('bot_1', 1, [], 115)
        else await accounts.stop('bot_1', 1)
        release()
        await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
        expect(puts).toEqual([])
      }
    })
  }

  test('uploads at once are capped and the size asked has a ceiling', async () => {
    const { accounts, open, receive, upload, puts } = harness()
    const socket = await open()
    let release = () => {}

    socket.gate = { opened: new Promise<void>((resolve) => (release = resolve)), honour: true }
    accounts.media('bot_1', 1, ['audio'], 116)
    const pending = []

    for (let i = 0; i <= MAX_UPLOADS; i++) receive(socket, `A${i}`, voiceNote)
    for (let i = 0; i < MAX_UPLOADS; i++) pending.push(upload(`A${i}`))
    await expect(upload(`A${MAX_UPLOADS}`)).rejects.toMatchObject({ code: 'busy' })
    await expect(upload(`A${MAX_UPLOADS}`, { maxBytes: 2 ** 40 })).rejects.toMatchObject({
      code: 'bad_request',
    })
    release()
    await Promise.all(pending)
    expect(await upload(`A${MAX_UPLOADS}`)).toEqual({ bytes: 4 })
    expect(puts.length).toBe(MAX_UPLOADS + 1)
  })

  test('an upload address is https without credentials', () => {
    expect(uploadUrlOf(UPLOAD).host).toBe('uploads.example.test')
    expect(() => uploadUrlOf('ftp://x/y')).toThrow('invalid upload url')
  })
})

test('the hello answer announces media upload with ordered choices', () => {
  const out: string[] = []
  const connection: Connection = { write: (d) => out.push(d), close: () => {} }
  const bridge = new Bridge('x'.repeat(40), async () => new MediaSocket(), codec)
  const feed = bridge.open(connection)

  feed(
    new TextEncoder().encode(
      encodeFrame({ t: 'req', id: 1, m: 'hello', p: { client: 'c'.repeat(64), protocol: 2 } }),
    ),
  )
  expect(JSON.parse(out[0]!).r.features).toEqual([
    'media.revision',
    'media.staged',
    'media.files',
    'message.history',
    'contact.picture',
  ])
  expect(handshakeProof).toBeDefined()
})
