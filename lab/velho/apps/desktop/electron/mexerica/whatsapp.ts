import {
  pairingStreamReader,
  readWhatsappCapabilities,
  runWhatsapp,
} from '../../src/mexerica/whatsapp/client.ts'
import { botPath } from '../../src/mexerica/whatsapp/contract.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { send } from '../agent/notify.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import type { WhatsappOp, WhatsappRequest } from '../../src/mexerica/whatsapp/client.ts'
import type { PairingEvent } from '../../src/mexerica/whatsapp/contract.ts'
import type { WhatsappPairingMessage } from '../../src/mexerica/window-api.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

/** Only the window that asked hears its bot's QR; nothing of it is logged or stored. */
const PAIRING_CHANNEL = 'mexerica:whatsappPairing'

const request: WhatsappRequest = (method, path, body) => callJson(method, path, body)
const streams = new Map<string, AbortController>()
const streamKey = (sender: WebContents, botId: string) => `${String(sender.id)}:${botId}`

/** Follows one bot's pairing stream for the window that asked, until it closes or is stopped. */
async function followPairing(sender: WebContents, teamId: string, botId: string) {
  const key = streamKey(sender, botId)
  const path = botPath(teamId, botId, '/pair/events')

  streams.get(key)?.abort()
  const stop = new AbortController()

  streams.set(key, stop)
  sender.once('destroyed', () => stop.abort())
  const deliver = (event: PairingEvent) =>
    send(sender, PAIRING_CHANNEL, { botId, event } satisfies WhatsappPairingMessage)

  try {
    const account = await agentAccount()
    const res = await fetch(`${account.api}${path}`, {
      headers: {
        authorization: `Bearer ${account.token}`,
        accept: 'text/event-stream',
        'accept-encoding': 'identity',
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      },
      signal: AbortSignal.any([stop.signal, account.signal]),
    })

    if (!res.ok || !res.body) return
    const read = pairingStreamReader(deliver)
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()

    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      read(value)
    }
  } catch {
    // A closed window, a stop or a lost connection end the stream the same way.
  } finally {
    if (streams.get(key) === stop) streams.delete(key)
    if (!stop.signal.aborted) deliver({ type: 'closed' })
  }
}

/** The WhatsApp screen's IPC channels, spread into the app's (main-channels.ts). */
export const whatsappChannels = {
  'mexerica:whatsappCapabilities': () => readWhatsappCapabilities(request),
  'mexerica:whatsapp': (_e: unknown, teamId: string, botId: string, op: WhatsappOp) =>
    runWhatsapp(request, teamId, botId, op),
  'mexerica:whatsappPairStart': (e: IpcMainInvokeEvent, teamId: string, botId: string) => {
    botPath(teamId, botId)
    void followPairing(e.sender, teamId, botId)
  },
  'mexerica:whatsappPairStop': (e: IpcMainInvokeEvent, botId: string) => {
    const key = streamKey(e.sender, botId)

    streams.get(key)?.abort()
    streams.delete(key)
  },
}
