// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { afterEach, describe, expect, test } from 'bun:test'
import { createCipheriv, createHmac, randomBytes } from 'node:crypto'

import { getMediaKeys } from 'baileys'

import { downloadableOf, fetchMedia, mediaSourceOf, type MediaKeys } from './media'

const servers: Array<{ stop(force?: boolean): void }> = []

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true)
})

async function keysFor(type: 'audio' | 'video') {
  const mediaKey = randomBytes(32)
  const { iv, cipherKey, macKey } = await getMediaKeys(mediaKey, type)

  return { mediaKey, keys: { iv, cipherKey, macKey: macKey! } as MediaKeys }
}

function encrypt(plain: Uint8Array, keys: MediaKeys): Uint8Array {
  const cipher = createCipheriv('aes-256-cbc', keys.cipherKey, keys.iv)
  const body = Buffer.concat([cipher.update(plain), cipher.final()])
  const mac = createHmac('sha256', keys.macKey)
    .update(keys.iv)
    .update(body)
    .digest()
    .subarray(0, 10)

  return Buffer.concat([body, mac])
}

function serve(fetch: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch })

  servers.push(server)

  return new URL(`http://127.0.0.1:${server.port}/media`)
}

describe('fetching WhatsApp media', () => {
  test('decrypts in memory with the keys WhatsApp derives, in small reads', async () => {
    const { keys } = await keysFor('audio')
    const plain = randomBytes(70_001)
    const encrypted = encrypt(plain, keys)
    const url = serve(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (let at = 0; at < encrypted.length; at += 7) {
                controller.enqueue(encrypted.subarray(at, at + 7))
              }
              controller.close()
            },
          }),
        ),
    )
    const bytes = await fetchMedia(url, keys, plain.length, AbortSignal.timeout(5000))

    expect(Buffer.from(bytes).equals(plain)).toBe(true)
  })

  test('a wrong MAC, a size over the limit or an expired media is refused', async () => {
    const { keys } = await keysFor('video')
    const plain = randomBytes(100)
    const encrypted = Buffer.from(encrypt(plain, keys))
    const signal = () => AbortSignal.timeout(5000)

    const tampered = Buffer.from(encrypted)

    tampered[tampered.length - 1]! ^= 1
    await expect(
      fetchMedia(
        serve(() => new Response(tampered)),
        keys,
        1000,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'download_failed' })
    await expect(
      fetchMedia(
        serve(() => new Response(encrypted)),
        keys,
        50,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'media_too_large' })
    await expect(
      fetchMedia(
        serve(() => new Response(null, { status: 410 })),
        keys,
        1000,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'media_expired' })
  })

  test('cancelling while the server holds back the headers closes the connection at once', async () => {
    const { keys } = await keysFor('audio')
    let closed = false
    let reached = () => {}
    const arrived = new Promise<void>((resolve) => (reached = resolve))
    const url = serve(
      (request) =>
        new Promise<Response>((resolve) => {
          reached()
          request.signal.addEventListener('abort', () => {
            closed = true
            resolve(new Response(null))
          })
        }),
    )
    const controller = new AbortController()
    const started = Date.now()
    const pending = fetchMedia(url, keys, 1000, controller.signal)

    await arrived
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    expect(Date.now() - started).toBeLessThan(2000)
    await Bun.sleep(50)
    expect(closed).toBe(true)
  })

  test('a redirect is never followed', async () => {
    const { keys } = await keysFor('audio')
    let followed = false
    const elsewhere = serve(() => {
      followed = true

      return new Response('x')
    })
    const url = serve(() => Response.redirect(elsewhere.toString(), 302))

    await expect(fetchMedia(url, keys, 1000, AbortSignal.timeout(5000))).rejects.toMatchObject({
      code: 'download_failed',
    })
    expect(followed).toBe(false)
  })
})

describe('where media comes from', () => {
  test('a direct path goes to the WhatsApp media host, a WhatsApp url host is kept', () => {
    expect(mediaSourceOf({ directPath: '/v/t62/abc?ccb=1' }).toString()).toBe(
      'https://mmg.whatsapp.net/v/t62/abc?ccb=1',
    )
    expect(
      mediaSourceOf({
        directPath: '/v/t62/abc',
        url: 'https://media-gru1-1.cdn.whatsapp.net/v/t62/abc',
      }).host,
    ).toBe('media-gru1-1.cdn.whatsapp.net')
    expect(
      mediaSourceOf({ directPath: '/v/abc', url: 'https://evil.example.test/v/abc' }).host,
    ).toBe('mmg.whatsapp.net')
  })

  test('any other host, scheme, port or crafted path is refused before connecting', () => {
    for (const part of [
      { url: 'https://evil.example.test/v/abc' },
      { url: 'http://mmg.whatsapp.net/v/abc' },
      { url: 'https://mmg.whatsapp.net:8443/v/abc' },
      { url: 'https://u:p@mmg.whatsapp.net/v/abc' },
      { url: 'https://whatsapp.net.evil.example.test/v' },
      { directPath: '//evil.example.test/x' },
      { directPath: '/@evil.example.test/x' },
      { directPath: 'evil.example.test/x' },
      { directPath: '/x\\y' },
      {},
    ]) {
      expect(() => mediaSourceOf(part)).toThrow('media source not allowed')
    }
  })

  test('the kept reference has only what download and renewal need', () => {
    const kept = downloadableOf(
      { key: { remoteJid: '5511@s.whatsapp.net', id: 'V1', fromMe: false } },
      {
        videoMessage: {
          url: 'https://mmg.whatsapp.net/v/x',
          directPath: '/v/x',
          mediaKey: 'a2V5',
          mimetype: 'video/mp4',
          caption: 'segredo',
          jpegThumbnail: 'dGh1bWI=',
          accessibilityLabel: 'rótulo',
          annotations: [{ text: 'nota' }],
          contextInfo: { quotedMessage: { conversation: 'citado' } },
        },
      },
    )

    expect(kept).toEqual({
      key: { remoteJid: '5511@s.whatsapp.net', id: 'V1', fromMe: false, participant: undefined },
      message: {
        videoMessage: {
          url: 'https://mmg.whatsapp.net/v/x',
          directPath: '/v/x',
          mediaKey: 'a2V5',
          mimetype: 'video/mp4',
        },
      },
    })
  })
})
