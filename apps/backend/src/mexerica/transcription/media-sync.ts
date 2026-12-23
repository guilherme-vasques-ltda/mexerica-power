// Which received media the bridge may keep for each number: only the kinds its owner turned on,
// only while the server can send media and the owner has a key to pay with.
import { allowBridgeMedia, BRIDGE_MEDIA } from './bridge-media'
import {
  botChoice,
  botTranscriptionSettings,
  markStorageMedia,
  storageMediaLeft,
  markSynced,
  mediaTurnedOn,
  unconfirmBot,
  UNSYNCED_PAGE,
  unsyncedBots,
} from './bot-settings'
import { enqueueJob } from './jobs'
import { transcribes, TRANSCRIPTION_MEDIA } from './settings'

import type { BotChoice } from './bot-settings'
import type { BridgeMediaType } from './bridge-media'
import type { BotTranscriptionSettings } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { BridgeClient, BridgeEvents } from '@/mexerica/whatsapp/bridge-client'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

type Bridge = Pick<BridgeClient, 'request' | 'features'>

export type MediaSyncDeps = {
  settings: () => MexericaTranscriptionSettings
  /** Whether someone pays for the owner's files: their own provider key, or the operator's. */
  canPay(userId: string): Promise<boolean>
  botSettings?: (botId: string) => Promise<BotTranscriptionSettings>
  /** Whether the bot's own storage keeps every received audio and video (MEP-180 S7). */
  storesMedia?: () => boolean
  /** Raises the revision of the numbers whose list changes when the storage turns on or off. */
  markStorage?: (on: boolean, botId?: string) => Promise<void>
}

export type BotSyncDeps = MediaSyncDeps & {
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  choice?: (botId: string) => Promise<BotChoice>
  markSynced?: (botId: string, rev: number) => Promise<void>
}

export type OpenSyncDeps = BotSyncDeps & {
  unconfirm?: (botId: string) => Promise<void>
  delay?: (ms: number) => Promise<void>
}

/** Someone pays for the owner's files: the operator's key where there is one, else their own. */
export const someonePays =
  (settings: () => MexericaTranscriptionSettings, ownKey: (userId: string) => Promise<boolean>) =>
  async (userId: string) =>
    Boolean(settings().managedKey) || (await ownKey(userId))

/** Only a server that knows whether its storage keeps media marks the numbers for it. */
function markStorage(deps: MediaSyncDeps, botId?: string): Promise<void> {
  if (!deps.storesMedia) return Promise.resolve()

  return (deps.markStorage ?? markStorageMedia)(deps.storesMedia(), botId)
}

/**
 * Whether the bridge's lists need keeping up: while transcription or the bot storage wants media,
 * and, once the storage turned off, until no number holds its list any more.
 */
export async function mediaSyncDue(
  deps: MediaSyncDeps & { storedLeft?: () => Promise<boolean> },
): Promise<boolean> {
  if (deps.settings().enabled || deps.storesMedia?.()) return true

  return deps.storesMedia !== undefined && (await (deps.storedLeft ?? storageMediaLeft)())
}

/**
 * The kinds this number's media may be kept for: every kind while the bot's storage keeps them,
 * and otherwise those to transcribe, none unless everything needed is there.
 */
export async function bridgeMediaTypes(
  deps: MediaSyncDeps,
  number: Pick<WhatsappNumber, 'botId' | 'ownerId'>,
  settings?: BotTranscriptionSettings,
): Promise<BridgeMediaType[]> {
  if (deps.storesMedia?.()) return [...BRIDGE_MEDIA]
  const server = deps.settings()

  if (!server.enabled || server.uploadHosts.length === 0) return []
  if (!(await deps.canPay(number.ownerId))) return []

  return mediaTurnedOn(
    settings ?? (await (deps.botSettings ?? botTranscriptionSettings)(number.botId)),
  )
}

const locks = new Map<string, Promise<unknown>>()

/** One bot's syncs run one after the other in this server copy, so an older one never lands last. */
function serialized<T>(botId: string, run: () => Promise<T>): Promise<T> {
  const next = (locks.get(botId) ?? Promise.resolve()).catch(() => undefined).then(run)
  const settled = next.catch(() => undefined)

  locks.set(botId, settled)
  void settled.then(() => {
    if (locks.get(botId) === settled) locks.delete(botId)
  })

  return next
}

/**
 * Sends the bot's choice, read again under its lock, to the bridge with its revision, and records
 * the revision the bridge says it holds. Returns null when the number is not linked to that
 * attempt: the bridge keeps nothing for it. Throws when the bridge did not confirm; the revision
 * then stays unconfirmed and the sweep tries again.
 */
export function syncBotMedia(
  deps: BotSyncDeps,
  bridge: Bridge,
  botId: string,
  options: { generation?: number } = {},
): Promise<BridgeMediaType[] | null> {
  return serialized(botId, async () => {
    const number = await deps.numbers.get(botId)

    if (number?.state !== 'connected' && number?.state !== 'reconnecting') return null
    if (options.generation !== undefined && number.generation !== options.generation) return null
    const choice = await (deps.choice ?? botChoice)(botId)

    // Never chosen: the bridge keeps nothing by default, so there is nothing to say.
    if (choice.rev === 0) return []
    const types = await bridgeMediaTypes(deps, number, choice.settings)
    const applied = await allowBridgeMedia(bridge, botId, number.generation, types, choice.rev)

    await (deps.markSynced ?? markSynced)(botId, applied)

    return types
  })
}

/** Retries every linked number whose last choice the bridge has not confirmed. */
export async function resyncBridgeMedia(
  deps: BotSyncDeps & { unsynced?: (after?: string) => Promise<string[]> },
  bridge: Bridge | ((botId: string) => Bridge | null | Promise<Bridge | null>),
): Promise<void> {
  const send = async (botId: string) => {
    const link = typeof bridge === 'function' ? await bridge(botId) : bridge

    if (link) await syncBotMedia(deps, link, botId)
  }

  await markStorage(deps)
  // Page by id, so numbers that keep failing never hide the ones after them.
  for (let after: string | undefined; ;) {
    const page = await (deps.unsynced ?? unsyncedBots)(after)

    for (const botId of page) await send(botId).catch(() => undefined)
    if (page.length < UNSYNCED_PAGE) return
    after = page.at(-1)
  }
}

/** How often, and for how long, an opened number is waited for to read as linked. */
const OPEN_WAIT_MS = 500
const OPEN_TRIES = 10

/**
 * When a number's socket opens, the bridge may keep no media yet: it learns the kinds again here.
 * The confirmation is forgotten first, so if the number is not saved as linked in time the sweep
 * sends the choice later; meanwhile this waits a few seconds for the WhatsApp service to save it.
 */
export function mediaOnOpen(deps: OpenSyncDeps) {
  return async (bridge: Bridge, event: BridgeEvents['account.state']): Promise<void> => {
    if (event.state !== 'open' || event.generation === undefined) return
    await markStorage(deps, event.account)
    await (deps.unconfirm ?? unconfirmBot)(event.account)
    const delay = deps.delay ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))

    for (let tries = 0; tries < OPEN_TRIES; tries++) {
      if (tries) await delay(OPEN_WAIT_MS)
      const sent = await syncBotMedia(deps, bridge, event.account, {
        generation: event.generation,
      })

      if (sent) return
    }
  }
}

const COUNT = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

/**
 * Queues a stored message's audio or video when its owner turned that kind on. Whether the contact
 * counts, and everything else, is checked again before anything leaves.
 */
export function transcriptionIntake(
  deps: MediaSyncDeps & {
    keys: () => SessionSealKeys
    now?: () => Date
    enqueue?: typeof enqueueJob
    choice?: (botId: string) => Promise<BotChoice>
  },
) {
  return async (number: WhatsappNumber, event: BridgeEvents['message.received']): Promise<void> => {
    const media = event.media
    const type = TRANSCRIPTION_MEDIA.find((kind) => kind === media?.type)
    const seconds = COUNT(media?.seconds)
    const bytes = COUNT(media?.bytes)
    const settings = deps.settings()

    if (!type || seconds === null || bytes === null || event.fromMe) return
    if (!settings.enabled || settings.uploadHosts.length === 0) return
    const choice = await (deps.choice ?? botChoice)(number.botId)

    if (!transcribes(choice.settings, type)) return
    await (deps.enqueue ?? enqueueJob)(
      deps.keys(),
      {
        botId: number.botId,
        teamId: number.teamId,
        ownerId: number.ownerId,
        generation: number.generation,
        choiceRev: choice.rev,
        type,
        seconds,
        bytes,
        chat: event.chat,
        waId: event.id,
      },
      (deps.now ?? (() => new Date()))(),
    )
  }
}
