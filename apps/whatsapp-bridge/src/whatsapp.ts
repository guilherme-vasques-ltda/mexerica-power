// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import makeWASocket, {
  Browsers,
  BufferJSON,
  getMediaKeys,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
  proto,
} from 'baileys'
import pino from 'pino'

import type { Connect, SocketLike } from './accounts'
import { fetchMedia, mediaPartOf, mediaSourceOf } from './media'
import { fetchPicture } from './picture'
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
    shouldSyncHistoryMessage: ({ syncType }) =>
      syncType === proto.HistorySync.HistorySyncType.INITIAL_BOOTSTRAP ||
      syncType === proto.HistorySync.HistorySyncType.RECENT,
    generateHighQualityLinkPreview: false,
  })

  socket.ev.on('creds.update', () => {
    void keys.saveCreds().catch(() => {
      say('session write failed')
    })
  })

  /**
   * WhatsApp media, fetched by the bridge itself so the GET can be cancelled and its host checked.
   * An expired media answers `media_expired`; the bridge does not ask the phone to send it again.
   */
  const downloadMedia = async (
    message: unknown,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> => {
    const found = mediaPartOf((message as any)?.message)

    if (!found?.part.mediaKey) throw new ProtocolError('download_failed', 'media download failed')
    const url = mediaSourceOf(found.part)
    const { iv, cipherKey, macKey } = await getMediaKeys(found.part.mediaKey, found.type)

    if (!macKey) throw new ProtocolError('download_failed', 'media download failed')

    return fetchMedia(url, { iv, cipherKey, macKey }, maxBytes, signal)
  }

  /** The chat's profile picture, small; null when it has none or its privacy hides it. */
  const profilePicture = async (jid: string, signal: AbortSignal) => {
    const address = await socket.profilePictureUrl(jid, 'preview', 10_000).catch(() => undefined)

    return address ? fetchPicture(address, signal) : null
  }

  return Object.assign(socket, { downloadMedia, profilePicture }) as unknown as SocketLike
}
