// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import makeWASocket, {
  Browsers,
  BufferJSON,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
} from 'baileys'
import type { Readable } from 'node:stream'

import pino from 'pino'

import type { Connect, SocketLike } from './accounts'
import { ProtocolError } from './protocol'
import { say } from './quiet'
import type { Codec } from './session'

const silent = pino({ level: 'silent' })

export const codec: Codec = {
  encode: (value) => JSON.stringify(value, BufferJSON.replacer),
  decode: (text) => JSON.parse(text, BufferJSON.reviver),
  initCreds: initAuthCreds,
}

let version: Promise<[number, number, number] | undefined> | undefined

/** The current WhatsApp Web version; the one built into the library ages and stops getting a QR. */
function webVersion(): Promise<[number, number, number] | undefined> {
  version ??= fetchLatestWaWebVersion({})
    .then((latest) => latest.version as [number, number, number])
    .catch(() => {
      version = undefined

      return undefined
    })

  return version
}

/** Opens one WhatsApp Web socket whose session lives on the server. Library logs stay silent. */
export const connectWhatsApp: Connect = async (_account, keys) => {
  const creds = await keys.loadCreds()
  const current = await webVersion()
  const socket = makeWASocket({
    ...(current ? { version: current } : {}),
    auth: {
      creds,
      keys: makeCacheableSignalKeyStore(
        { get: (type, ids) => keys.get(type, ids), set: (data) => keys.set(data as never) },
        silent,
      ),
    },
    logger: silent,
    browser: Browsers.ubuntu('Mexerica'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    generateHighQualityLinkPreview: false,
  })

  socket.ev.on('creds.update', () => {
    void keys.saveCreds().catch(() => {
      say('session write failed')
    })
  })

  const downloadMedia = async (
    message: unknown,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> => {
    const cancelled = () => new ProtocolError('cancelled', 'media transfer cancelled')

    if (signal.aborted) throw cancelled()
    const stream = (await downloadMediaMessage(
      message as never,
      'stream',
      { options: { signal } },
      { logger: silent, reuploadRequest: socket.updateMediaMessage },
    )) as Readable
    const stop = () => stream.destroy()
    const chunks: Buffer[] = []
    let total = 0

    signal.addEventListener('abort', stop, { once: true })
    try {
      for await (const chunk of stream as AsyncIterable<Buffer>) {
        total += chunk.length
        if (total > maxBytes) throw new ProtocolError('media_too_large', 'media too large')
        chunks.push(chunk)
      }
      if (signal.aborted) throw cancelled()
    } finally {
      signal.removeEventListener('abort', stop)
      stream.destroy()
    }
    const bytes = Buffer.concat(chunks, total)

    chunks.length = 0

    return bytes
  }

  return Object.assign(socket, { downloadMedia }) as unknown as SocketLike
}
