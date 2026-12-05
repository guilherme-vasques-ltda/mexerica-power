// What the WhatsApp area needs from transcription, built in one place so its own files only gain
// a hook each. Nothing here runs a request while transcription is off.
import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { findTranscriptTarget, writeTranscript } from '@/mexerica/whatsapp/inbox-transcript'

import { addTranscriptionBotRoutes } from './bot-routes'
import { botTranscriptionSettings } from './bot-settings'
import { mongoTranscriptionKeyStore } from './key-store'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import { mediaOnOpen, transcriptionIntake } from './media-sync'
import { mongoJobQueue, startTranscriptionWorker } from './worker'

import type { MediaSyncDeps } from './media-sync'
import type { AuthVariables } from '@/middleware/auth'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type { NumberStore } from '@/mexerica/whatsapp/numbers'
import type { Owned } from '@/mexerica/whatsapp/route-guards'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'
import type { Hono } from 'hono'

type Wiring = {
  keys: () => SessionSealKeys
  numbers: Pick<NumberStore, 'get' | 'ensure'>
  /** The bridge while it is linked; null otherwise. */
  bridge: () => BridgeClient | null
  log?: (event: string) => void
}

const settings = () => config.mexericaTranscription
const keyStore = () => mongoTranscriptionKeyStore()

async function ownerKey(userId: string): Promise<string | null> {
  const stored = await keyStore().get(userId, TRANSCRIPTION_KEY_PROVIDER)

  return stored ? decryptLinearSecret(stored.secret) : null
}

const syncDeps: MediaSyncDeps = {
  settings,
  hasKey: async (userId) => Boolean(await keyStore().get(userId, TRANSCRIPTION_KEY_PROVIDER)),
  botSettings: botTranscriptionSettings,
}

/** The hooks the WhatsApp service calls: queue a received media, and re-allow it on open. */
export function transcriptionServiceHooks(wiring: Wiring) {
  const onOpen = mediaOnOpen({ ...syncDeps, numbers: wiring.numbers })

  return {
    transcribe: transcriptionIntake({ ...syncDeps, keys: wiring.keys }),
    onAccountState: (bridge: BridgeClient, event: Parameters<typeof onOpen>[1]) => {
      if (settings().enabled) {
        void onOpen(bridge, event).catch(() => wiring.log?.('transcription.media_sync_failed'))
      }
    },
  }
}

/** Starts the queue's worker once; it stays idle while transcription is off. */
let stop: (() => void) | undefined

export function startWhatsappTranscription(wiring: Wiring): void {
  stop ??= startTranscriptionWorker({
    settings,
    keys: wiring.keys,
    numbers: wiring.numbers,
    botSettings: botTranscriptionSettings,
    ownerKey,
    bridge: wiring.bridge,
    target: (botId, chat, waId) => findTranscriptTarget(wiring.keys(), botId, chat, waId),
    write: (target, media, transcript) =>
      writeTranscript(wiring.keys(), target, media, transcript, new Date()),
    queue: mongoJobQueue,
    log: wiring.log,
  })
}

/** The owner's per-bot choice, on the WhatsApp routes and behind their gates. */
export function addWhatsappTranscriptionRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  wiring: Wiring & { owned: Owned },
): void {
  addTranscriptionBotRoutes(app, { ...syncDeps, ...wiring })
}
