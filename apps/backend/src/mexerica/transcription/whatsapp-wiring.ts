// What the WhatsApp area needs from transcription, built in one place so its own files only gain
// a hook each. Nothing here runs a request while transcription is off.
import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { storageContext } from '@/mexerica/bot-storage/context'
import { meterTranscription } from '@/mexerica/metering/sources'
import { storedMediaSource } from '@/mexerica/bot-storage/whatsapp-media-source'
import { findTranscriptTarget, writeTranscript } from '@/mexerica/whatsapp/inbox-transcript'

import { addTranscriptionBotRoutes } from './bot-routes'
import { botChoice, botTranscriptionSettings } from './bot-settings'
import { transcriptJustAsked } from './jobs'
import { mongoTranscriptionKeyStore } from './key-store'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import {
  mediaOnOpen,
  mediaSyncDue,
  resyncBridgeMedia,
  someonePays,
  transcriptionIntake,
} from './media-sync'
import { mongoJobQueue, mongoMinuteBook } from './worker'
import { startTranscriptionWorker } from './worker-loop'
import { preferenceOf, TRANSCRIPTION_PROVIDERS } from './preferences'

import type { TranscriptionBotRouteDeps } from './bot-routes'
import type { MediaSyncDeps } from './media-sync'
import type { TranscriptionProvider } from './preferences'
import type { OwnerKey, WorkerDeps } from './worker'
import type { AuthVariables } from '@/middleware/auth'
import type { NumberStore } from '@/mexerica/whatsapp/numbers'
import type { Owned } from '@/mexerica/whatsapp/route-guards'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'
import type { Hono } from 'hono'

type Wiring = {
  keys: () => SessionSealKeys
  numbers: Pick<NumberStore, 'get' | 'ensure'>
  /** The bot's bridge while it is linked; null otherwise. */
  bridge: WorkerDeps['bridge']
  /** Host mode: how a message is found and its transcript kept, and whether media can leave. */
  target?: WorkerDeps['target']
  write?: WorkerDeps['write']
  sends?: NonNullable<TranscriptionBotRouteDeps['sends']>
  log?: (event: string) => void
}

const settings = () => config.mexericaTranscription
const keyStore = () => mongoTranscriptionKeyStore()

async function ownerKey(
  userId: string,
  provider: TranscriptionProvider = TRANSCRIPTION_KEY_PROVIDER,
): Promise<OwnerKey | null> {
  const stored = await keyStore().get(userId, provider)

  return stored ? { key: decryptLinearSecret(stored.secret), revision: stored.revision } : null
}

const syncDeps: MediaSyncDeps = {
  settings,
  // Whether a month's minutes are left is the worker's to check, before anything is downloaded.
  // Any own key lets the media in: the worker then fails clearly if it is not the picked provider's.
  canPay: someonePays(settings, async (userId) =>
    (
      await Promise.all(TRANSCRIPTION_PROVIDERS.map((provider) => keyStore().get(userId, provider)))
    ).some(Boolean),
  ),
  botSettings: botTranscriptionSettings,
  storesMedia: () => config.mexericaBotStorage.enabled,
}

/** The hooks the WhatsApp service calls: queue a received media, and re-allow it on open. */
export function transcriptionServiceHooks(wiring: Wiring) {
  const onOpen = mediaOnOpen({ ...syncDeps, numbers: wiring.numbers })

  return {
    transcribe: transcriptionIntake({ ...syncDeps, keys: wiring.keys }),
    onAccountState: (...[bridge, event]: Parameters<typeof onOpen>) => {
      void mediaSyncDue(syncDeps)
        .then((due) => (due ? onOpen(bridge, event) : undefined))
        .catch(() => wiring.log?.('transcription.media_sync_failed'))
    },
  }
}

/** A choice the bridge has not confirmed is sent again this often. */
const RESYNC_MS = 60_000

let stop: (() => void) | undefined

/** Starts the queue's worker and the bridge resync once; both stay idle while it is off. */
/**
 * Whether the bot's wake should wait for a transcript asked for moments ago, so the bot reads the
 * text and not "pending". A failure never stops the wake.
 */
export function transcriptionWakeHold(botId: string, now: Date): Promise<boolean> {
  if (!settings().enabled) return Promise.resolve(false)

  return transcriptJustAsked(botId, now).catch(() => false)
}

export function startWhatsappTranscription(wiring: Wiring): void {
  if (stop) return
  const resync = setInterval(() => {
    void mediaSyncDue(syncDeps)
      .then((due) =>
        due
          ? resyncBridgeMedia({ ...syncDeps, numbers: wiring.numbers }, wiring.bridge)
          : undefined,
      )
      .catch(() => wiring.log?.('transcription.media_resync_failed'))
  }, RESYNC_MS)

  resync.unref?.()
  const stopWorker = startTranscriptionWorker({
    settings,
    keys: wiring.keys,
    numbers: wiring.numbers,
    choice: botChoice,
    ownerKey,
    preference: preferenceOf,
    bridge: wiring.bridge,
    target:
      wiring.target ??
      ((botId, chat, waId) => findTranscriptTarget(wiring.keys(), botId, chat, waId)),
    write:
      wiring.write ??
      ((target, media, transcript, options) =>
        writeTranscript(wiring.keys(), target, media, transcript, new Date(), options)),
    stored: (target, since) =>
      config.mexericaBotStorage.enabled
        ? storedMediaSource(storageContext(), target, since)
        : Promise.resolve(null),
    queue: mongoJobQueue,
    usage: mongoMinuteBook,
    meter: meterTranscription,
    log: wiring.log,
  })

  stop = () => {
    clearInterval(resync)
    stopWorker()
  }
}

/** The owner's per-bot choice, on the WhatsApp routes and behind their gates. */
export function addWhatsappTranscriptionRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  wiring: Wiring & { owned: Owned },
): void {
  addTranscriptionBotRoutes(app, { ...syncDeps, ...wiring })
}
