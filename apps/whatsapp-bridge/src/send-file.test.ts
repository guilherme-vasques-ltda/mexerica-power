// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { describe, expect, test } from 'bun:test'

import { Accounts, type SocketLike } from './accounts'
import { MAX_UPLOAD_BYTES } from './media'
import { SessionKeys } from './session'
import { codec } from './whatsapp'

const TO = '5511900001111@s.whatsapp.net'
const rpc = async (method: string) => (method === 'auth.read' ? { values: {} } : {})

/** One open number whose downloads `answer` gives; `sent` holds what reached WhatsApp. */
async function open(
  answer: (url: string, init: RequestInit) => Promise<Response>,
  whatsapp?: () => Promise<unknown>,
) {
  const sent: Array<{ jid: string; content: any; options: any }> = []
  let fire: (event: string, payload: unknown) => void = () => undefined
  const accounts = new Accounts(
    async () => {
      const listeners = new Map<string, Array<(payload: any) => void>>()

      fire = (event, payload) => {
        for (const listener of listeners.get(event) ?? []) listener(payload)
      }

      return {
        ev: {
          on: (event: string, listener: (payload: any) => void) =>
            listeners.set(event, [...(listeners.get(event) ?? []), listener]),
        },
        requestPairingCode: async () => 'ABCD1234',
        logout: async () => undefined,
        end: async () => undefined,
        sendMessage: async (jid: string, content: unknown, options: unknown) => {
          sent.push({ jid, content, options })
          if (whatsapp) return whatsapp()

          return { key: { id: `S${sent.length}` } }
        },
      } as unknown as SocketLike
    },
    (account) => new SessionKeys(account, rpc as never, codec),
    () => undefined,
    undefined,
    answer,
  )

  const start = async (generation: number) => {
    await accounts.start('bot_1', generation)
    fire('connection.update', { connection: 'open' })
  }

  await start(3)
  const at = { account: 'bot_1', generation: 3 }
  const fetchFile = (over: Record<string, unknown> = {}) =>
    accounts.fetchFile({
      ...at,
      url: 'https://files.example.test/one-time',
      type: 'image',
      mimetype: 'image/png',
      name: 'foto.png',
      bytes: 3,
      ...over,
    })
  const code = (run: Promise<{ id: string }>) =>
    run.then(
      (done) => done.id,
      (error: { code?: string }) => error.code,
    )
  const sendHeld = (token: string) => code(accounts.sendFile({ ...at, to: TO, token }))
  /** Both steps, as the server asks them when nothing changed in between. */
  const send = (over: Record<string, unknown> = {}) =>
    code(fetchFile(over).then(({ token }) => accounts.sendFile({ ...at, to: TO, ...over, token })))

  return { accounts, at, start, sent, send, fetchFile, sendHeld }
}

const three = async () => new Response(new Uint8Array([1, 2, 3]))

describe('a file of the bot (MEP-1803)', () => {
  test('each kind goes as WhatsApp shows it', async () => {
    const { sent, send } = await open(three)
    const quote = { id: 'Q1', fromMe: false }

    expect(await send({ caption: 'olha', quote })).toBe('S1')
    await send({ type: 'video', mimetype: 'video/mp4' })
    await send({ type: 'audio', mimetype: 'audio/ogg' })
    await send({ type: 'audio', mimetype: 'audio/mpeg' })
    await send({ type: 'document', mimetype: 'application/pdf', name: '../a/Contrato.pdf' })
    const data = Buffer.from([1, 2, 3])

    expect(sent.map(({ content }) => content)).toEqual([
      { image: data, mimetype: 'image/png', caption: 'olha' },
      { video: data, mimetype: 'video/mp4' },
      { audio: data, mimetype: 'audio/ogg; codecs=opus', ptt: true },
      { audio: data, mimetype: 'audio/mpeg' },
      { document: data, mimetype: 'application/pdf', fileName: 'Contrato.pdf' },
    ])
    expect(sent[0]).toMatchObject({ jid: TO, options: { quoted: { key: { id: 'Q1' } } } })
  })

  test('a file that is not whole, or not there, sends nothing', async () => {
    const answers: Array<() => Promise<Response>> = [
      async () => new Response(new Uint8Array(2)),
      async () => new Response(new Uint8Array(4)),
      async () => new Response('gone', { status: 403 }),
      async () => {
        throw new Error('offline')
      },
    ]

    for (const answer of answers) {
      const { sent, send } = await open(answer)

      expect(await send()).toBe('download_failed')
      expect(sent).toEqual([])
    }
  })

  test('a bad request downloads nothing', async () => {
    let asked = 0
    const { sent, send } = await open(async () => {
      asked++

      return three()
    })

    for (const bad of [
      { url: 'http://files.example.test/x' },
      { type: 'sticker' },
      { mimetype: 'image' },
      { name: '' },
      { bytes: 0 },
      { bytes: MAX_UPLOAD_BYTES + 1 },
      { generation: undefined },
    ])
      expect(await send(bad)).toBe('bad_request')
    expect(await send({ generation: 2 })).toBe('stale')
    expect(asked).toBe(0)
    for (const bad of [
      { to: 'someone' },
      { caption: 'x'.repeat(4097) },
      { type: 'audio', mimetype: 'audio/mpeg', caption: 'oi' },
    ])
      expect(await send(bad)).toBe('bad_request')
    expect(sent).toEqual([])
  })

  test('a held file goes once, a dropped one never, and none by the way of received media', async () => {
    const { accounts, at, sent, fetchFile, sendHeld } = await open(three)
    const { token, bytes } = await fetchFile()

    expect(bytes).toBe(3)
    expect(sent).toEqual([])
    expect(await sendHeld(token)).toBe('S1')
    expect(await sendHeld(token)).toBe('media_gone')
    const dropped = await fetchFile()

    accounts.dropMedia({ ...at, token: dropped.token })
    expect(await sendHeld(dropped.token)).toBe('media_gone')
    const file = await fetchFile()
    const put = accounts.sendMedia({
      ...at,
      token: file.token,
      uploadUrl: 'https://files.example.test/put',
    })

    await expect(put).rejects.toMatchObject({ code: 'cancelled' })
    expect(sent).toHaveLength(1)
  })

  test('a send WhatsApp never answers ends when the number stops, and frees its place', async () => {
    const { accounts, start, sent, fetchFile, sendHeld } = await open(
      three,
      () => new Promise(() => undefined),
    )
    const held = [await fetchFile(), await fetchFile()]
    const stuck = held.map(({ token }) => sendHeld(token))

    await expect(fetchFile()).rejects.toMatchObject({ code: 'busy' })
    await accounts.stop('bot_1', 3)
    expect(await Promise.all(stuck)).toEqual(['send_unconfirmed', 'send_unconfirmed'])
    expect(sent).toHaveLength(2)
    await start(4)
    expect((await fetchFile({ generation: 4 })).bytes).toBe(3)
  })

  test('a number stopped while the file arrives sends nothing, and frees its place', async () => {
    let arrive: (response: Response) => void = () => undefined
    const { accounts, sent, send } = await open(
      () =>
        new Promise((resolve) => {
          arrive = resolve
        }),
    )
    const first = send()
    const firstArrives = arrive
    const second = send()

    // Two at once are the most; turning received kinds off does not stop a file being sent.
    expect(await send()).toBe('busy')
    accounts.media('bot_1', 3, [], 1)
    arrive(await three())
    expect(await second).toBe('S1')
    await accounts.stop('bot_1', 3)
    firstArrives(await three())
    expect(['cancelled', 'not_started', 'download_failed']).toContain((await first) ?? '')
    expect(sent).toHaveLength(1)
  })
})
