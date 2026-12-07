// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { ProtocolError } from './protocol'

import type { Fetch } from './media'

/** A small preview is all the apps show; anything bigger is refused. */
export const MAX_PICTURE_BYTES = 256 * 1024

function isPictureHost(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    url.hostname.endsWith('.whatsapp.net')
  )
}

/**
 * The bytes of a profile picture WhatsApp named, fetched here so its address never leaves the
 * bridge: only https on a WhatsApp host, no redirect, an image, and at most `MAX_PICTURE_BYTES`.
 */
export async function fetchPicture(
  address: string,
  signal: AbortSignal,
  get: Fetch = fetch,
): Promise<Uint8Array> {
  const failed = () => new ProtocolError('picture_failed', 'picture download failed')
  let url: URL

  try {
    url = new URL(address)
  } catch {
    throw failed()
  }
  if (!isPictureHost(url)) throw failed()
  const response = await get(url.toString(), { method: 'GET', redirect: 'error', signal }).catch(
    () => {
      throw failed()
    },
  )
  const type = response.headers.get('content-type') ?? ''

  if (!response.ok || !response.body || !type.startsWith('image/')) {
    await response.body?.cancel().catch(() => undefined)
    throw failed()
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw failed()
    })

    if (done) break
    total += value.length
    if (total > MAX_PICTURE_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw failed()
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks)
}
