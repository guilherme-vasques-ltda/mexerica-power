// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import makeWASocket, {
  Browsers,
  BufferJSON,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
} from 'baileys'
import pino from 'pino'

import type { Connect, SocketLike } from './accounts'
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

  return socket as unknown as SocketLike
}
