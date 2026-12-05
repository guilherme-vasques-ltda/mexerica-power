// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import makeWASocket, {
  Browsers,
  BufferJSON,
  getMediaKeys,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
} from 'baileys'
import pino from 'pino'

import type { Connect, SocketLike } from './accounts'
import { fetchMedia, mediaPartOf, mediaSourceOf } from './media'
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

  const fetchOnce = async (message: any, maxBytes: number, signal: AbortSignal) => {
    const found = mediaPartOf(message?.message)

    if (!found?.part.mediaKey) throw new ProtocolError('download_failed', 'media download failed')
    const url = mediaSourceOf(found.part)
    const { iv, cipherKey, macKey } = await getMediaKeys(found.part.mediaKey, found.type)

    if (!macKey) throw new ProtocolError('download_failed', 'media download failed')

    return fetchMedia(url, { iv, cipherKey, macKey }, maxBytes, signal)
  }

  /** WhatsApp media, fetched by the bridge itself so the GET can be cancelled and its host checked. */
  const downloadMedia = async (
    message: unknown,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> => {
    try {
      return await fetchOnce(message, maxBytes, signal)
    } catch (error) {
      if (!(error instanceof ProtocolError) || error.code !== 'media_expired') throw error
    }
    const renewed = await new Promise<unknown>((resolve, reject) => {
      const stop = () => reject(new ProtocolError('cancelled', 'media transfer cancelled'))

      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      socket
        .updateMediaMessage(message as never)
        .then(resolve, () => reject(new ProtocolError('download_failed', 'media download failed')))
        .finally(() => signal.removeEventListener('abort', stop))
    })

    return fetchOnce(renewed, maxBytes, signal)
  }

  return Object.assign(socket, { downloadMedia }) as unknown as SocketLike
}
