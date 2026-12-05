// Which received media the bridge may keep for each number: only the kinds its owner turned on,
// only while the server can send media and the owner has a key to pay with.
import { allowBridgeMedia } from './bridge-media'
import {
  botChoice,
  botTranscriptionSettings,
  markSynced,
  mediaTurnedOn,
  unsyncedBots,
} from './bot-settings'
import { enqueueJob } from './jobs'
import { transcribes, TRANSCRIPTION_MEDIA } from './settings'

import type { BotChoice } from './bot-settings'
import type { BotTranscriptionSettings, TranscriptionMedia } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { BridgeClient, BridgeEvents } from '@/mexerica/whatsapp/bridge-client'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

type Bridge = Pick<BridgeClient, 'request' | 'features'>

export type MediaSyncDeps = {
  settings: () => MexericaTranscriptionSettings
  /** Whether the owner saved a provider key of their own. */
  hasKey(userId: string): Promise<boolean>
  botSettings?: (botId: string) => Promise<BotTranscriptionSettings>
}

export type BotSyncDeps = MediaSyncDeps & {
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  choice?: (botId: string) => Promise<BotChoice>
  markSynced?: (botId: string, rev: number) => Promise<void>
}

/** The kinds this number's media may be kept for; none unless everything needed is there. */
export async function bridgeMediaTypes(
  deps: MediaSyncDeps,
  number: Pick<WhatsappNumber, 'botId' | 'ownerId'>,
  settings?: BotTranscriptionSettings,
): Promise<TranscriptionMedia[]> {
  const server = deps.settings()

  if (!server.enabled || server.uploadHosts.length === 0) return []
  if (!(await deps.hasKey(number.ownerId))) return []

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
 * Sends the bot's choice, read again under its lock, to the bridge, and records the revision sent
 * once the bridge answered. A number that is not linked keeps nothing on the bridge. Throws when
 * the bridge did not answer; the revision then stays unconfirmed and the sweep tries again.
 */
export function syncBotMedia(
  deps: BotSyncDeps,
  bridge: Bridge,
  botId: string,
  options: { skipEmpty?: boolean; generation?: number } = {},
): Promise<TranscriptionMedia[]> {
  return serialized(botId, async () => {
    const number = await deps.numbers.get(botId)

    if (number?.state !== 'connected' && number?.state !== 'reconnecting') return []
    if (options.generation !== undefined && number.generation !== options.generation) return []
    const choice = await (deps.choice ?? botChoice)(botId)
    const types = await bridgeMediaTypes(deps, number, choice.settings)

    if (types.length || !options.skipEmpty) {
      await allowBridgeMedia(bridge, botId, number.generation, types)
    }
    await (deps.markSynced ?? markSynced)(botId, choice.rev)

    return types
  })
}

/** Retries every linked number whose last choice the bridge has not confirmed. */
export async function resyncBridgeMedia(
  deps: BotSyncDeps & { unsynced?: () => Promise<string[]> },
  bridge: Bridge,
): Promise<void> {
  for (const botId of await (deps.unsynced ?? unsyncedBots)()) {
    await syncBotMedia(deps, bridge, botId).catch(() => undefined)
  }
}

/**
 * When a number's socket opens, the bridge keeps no media yet: it learns the kinds again here.
 * A number with nothing turned on is not asked about at all.
 */
export function mediaOnOpen(deps: BotSyncDeps) {
  return async (bridge: Bridge, event: BridgeEvents['account.state']): Promise<void> => {
    if (event.state !== 'open' || event.generation === undefined) return
    await syncBotMedia(deps, bridge, event.account, {
      skipEmpty: true,
      generation: event.generation,
    })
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
    if (!transcribes(await (deps.botSettings ?? botTranscriptionSettings)(number.botId), type)) {
      return
    }
    await (deps.enqueue ?? enqueueJob)(
      deps.keys(),
      {
        botId: number.botId,
        teamId: number.teamId,
        ownerId: number.ownerId,
        generation: number.generation,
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
