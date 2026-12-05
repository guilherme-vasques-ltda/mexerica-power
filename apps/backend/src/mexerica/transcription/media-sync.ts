// Which received media the bridge may keep for each number: only the kinds its owner turned on,
// only while the server can send media and the owner has a key to pay with.
import { allowBridgeMedia } from './bridge-media'
import { botTranscriptionSettings, mediaTurnedOn } from './bot-settings'
import { enqueueJob } from './jobs'
import { transcribes, TRANSCRIPTION_MEDIA } from './settings'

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

/** The kinds this number's media may be kept for; none unless everything needed is there. */
export async function bridgeMediaTypes(
  deps: MediaSyncDeps,
  number: Pick<WhatsappNumber, 'botId' | 'ownerId'>,
): Promise<TranscriptionMedia[]> {
  const settings = deps.settings()

  if (!settings.enabled || settings.uploadHosts.length === 0) return []
  if (!(await deps.hasKey(number.ownerId))) return []

  return mediaTurnedOn(await (deps.botSettings ?? botTranscriptionSettings)(number.botId))
}

/** Tells the bridge the kinds of one linked number, an empty list included. */
export async function syncBridgeMedia(
  deps: MediaSyncDeps,
  bridge: Bridge,
  number: Pick<WhatsappNumber, 'botId' | 'ownerId' | 'generation'>,
): Promise<TranscriptionMedia[]> {
  const types = await bridgeMediaTypes(deps, number)

  await allowBridgeMedia(bridge, number.botId, number.generation, types)

  return types
}

/**
 * When a number's socket opens, the bridge keeps no media yet: it learns the kinds again here.
 * A number with nothing turned on is not asked about at all.
 */
export function mediaOnOpen(
  deps: MediaSyncDeps & { numbers: { get(botId: string): Promise<WhatsappNumber | null> } },
) {
  return async (bridge: Bridge, event: BridgeEvents['account.state']): Promise<void> => {
    if (event.state !== 'open' || event.generation === undefined) return
    const number = await deps.numbers.get(event.account)

    if (!number || number.generation !== event.generation) return
    const types = await bridgeMediaTypes(deps, number)

    if (types.length) await allowBridgeMedia(bridge, number.botId, number.generation, types)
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
