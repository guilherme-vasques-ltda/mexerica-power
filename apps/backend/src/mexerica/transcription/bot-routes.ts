// The owner's transcription choice for one bot's WhatsApp, beside its other WhatsApp settings.
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { bridgeUploadsMedia } from './bridge-media'
import { botTranscriptionSettings, saveBotTranscriptionSettings } from './bot-settings'
import { endBotJobs } from './jobs'
import { syncBotMedia } from './media-sync'
import { TRANSCRIPTION_MEDIA, transcriptionSettingsBody } from './settings'

import type { BotSyncDeps } from './media-sync'
import type { BotTranscriptionSettings } from './settings'
import type { WorkerDeps } from './worker-deps'
import type { AuthVariables } from '@/middleware/auth'
import type { NumberStore } from '@/mexerica/whatsapp/numbers'
import type { Owned } from '@/mexerica/whatsapp/route-guards'
import type { Hono } from 'hono'

export type TranscriptionBotRouteDeps = BotSyncDeps & {
  owned: Owned
  numbers: Pick<NumberStore, 'get' | 'ensure'>
  /** The bridge while it is linked; null otherwise. */
  bridge: WorkerDeps['bridge']
  /** Whether media can leave through what `bridge` answered; by its media steps when unset. */
  sends?: (bridge: Awaited<ReturnType<WorkerDeps['bridge']>>) => boolean
  read?: (botId: string) => Promise<BotTranscriptionSettings>
  save?: typeof saveBotTranscriptionSettings
  drop?: typeof endBotJobs
}

/**
 * `GET` and `PUT /:teamId/bots/:botId/transcription`, only for the bot's owner and only while
 * transcription is on; otherwise a 404, as from an older server. `ready` says whether media can
 * leave now: the server lists an upload host, the owner saved a key and the linked bridge can
 * send media. A change the bridge has not confirmed answers 202 with `pending`; it is sent
 * again until the bridge confirms it.
 */
export function addTranscriptionBotRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  deps: TranscriptionBotRouteDeps,
): void {
  const path = '/:teamId/bots/:botId/transcription'
  const read = deps.read ?? botTranscriptionSettings
  const save = deps.save ?? saveBotTranscriptionSettings
  const drop = deps.drop ?? endBotJobs
  const available = () => {
    if (!deps.settings().enabled) throw new AppError(404, 'not_found', 'Not found')
  }
  const sends = deps.sends ?? ((bridge) => Boolean(bridge && bridgeUploadsMedia(bridge)))
  const view = async (botId: string, userId: string, transcription: BotTranscriptionSettings) => {
    const bridge = await deps.bridge(botId)

    return {
      transcription,
      ready: deps.settings().uploadHosts.length > 0 && sends(bridge) && (await deps.canPay(userId)),
    }
  }

  app.get(path, async (c) => {
    available()
    const { botId, userId } = await deps.owned(c)

    return c.json(await view(botId, userId, await read(botId)))
  })

  app.put(path, zv('json', transcriptionSettingsBody), async (c) => {
    available()
    const { teamId, botId, userId } = await deps.owned(c)

    await deps.numbers.ensure({ botId, teamId, ownerId: userId })
    const saved = await save(botId, c.req.valid('json'))

    if (!saved) throw new AppError(404, 'not_found', 'Bot not found')
    const off = TRANSCRIPTION_MEDIA.filter((media) => !saved.settings[media])

    // What was turned off stops here first: nothing queued of it is sent, whatever the bridge says.
    if (off.length) await drop(botId, off, saved.rev)
    const number = await deps.numbers.get(botId)
    const linked = number?.state === 'connected' || number?.state === 'reconnecting'
    const bridge = await deps.bridge(botId)
    let confirmed = !linked

    if (linked && bridge) {
      confirmed = await syncBotMedia(deps, bridge, botId).then(
        () => true,
        () => false,
      )
    }
    const body = await view(botId, userId, saved.settings)

    return confirmed ? c.json(body) : c.json({ ...body, pending: true }, 202)
  })
}
