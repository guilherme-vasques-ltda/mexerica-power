// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { describe, expect, test } from 'bun:test'

import { fetchPicture, MAX_PICTURE_BYTES } from './picture'

const answer =
  (body: Uint8Array, type = 'image/jpeg', status = 200) =>
  async () =>
    new Response(body, { status, headers: { 'content-type': type } })
const signal = new AbortController().signal
const address = 'https://pps.whatsapp.net/v/t61/photo.jpg?oh=x'

describe('profile pictures', () => {
  test('only an image from a WhatsApp host, under the size limit, comes back', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const asked: string[] = []
    const get = async (url: string, init: RequestInit) => {
      asked.push(`${url} ${init.redirect}`)

      return answer(bytes)()
    }

    expect([...(await fetchPicture(address, signal, get))]).toEqual([1, 2, 3])
    expect(asked).toEqual([`${address} error`])
    for (const other of ['http://pps.whatsapp.net/a', 'https://example.com/a', 'not a url'])
      await expect(fetchPicture(other, signal, answer(bytes))).rejects.toThrow('picture')
    await expect(fetchPicture(address, signal, answer(bytes, 'text/html'))).rejects.toThrow()
    await expect(fetchPicture(address, signal, answer(bytes, 'image/jpeg', 404))).rejects.toThrow()
    await expect(
      fetchPicture(address, signal, answer(new Uint8Array(MAX_PICTURE_BYTES + 1))),
    ).rejects.toThrow()
  })
})
