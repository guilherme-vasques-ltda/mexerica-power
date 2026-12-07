import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'
import { storageContext } from '@/mexerica/bot-storage/context'
import { whatsappMediaStore } from '@/mexerica/bot-storage/whatsapp-media'
import {
  addWhatsappTranscriptionRoutes,
  startWhatsappTranscription,
  transcriptionServiceHooks,
  transcriptionWakeHold,
} from '@/mexerica/transcription/whatsapp-wiring'

import { dialBridge } from './bridge-client'
import { whatsappReady } from './capabilities'
import { whatsappToolModule } from './bot-tools'
import { mongoInbox } from './inbox'
import { liveInbox } from './inbox-life'
import { contactPictures } from './contact-pictures'
import { replyTarget } from './inbox-reply'
import { mongoNumberStore } from './numbers'
import { createMexericaWhatsappRoutes, ownBotOf } from './routes'
import { WhatsappService } from './service'
import { sessionSealKeys } from './session-crypto'
import { mongoReplyList } from './reply-list'
import { ownedBy } from './route-guards'
import { createTurnMcpRoutes } from './turn-mcp'
import { startWakeWorker } from './wake-worker'
import { botTurnRuntime, noteTurnRefusal } from './turn-runtime'
import { turnsOn, turnsOnFor } from './turn-gate'
import { runWakeTurn } from './wake-turn'
import { forgetPace, reserveReply } from './reply-pace'
import { mongoSealedRows } from './session-rows'
import { sealedSessionVault } from './session-vault'

import type { Inbox } from './inbox'
import type { WhatsappNumber } from './numbers'
import type { BotToolDeps } from './reply-send'
import type { WhatsappLink } from './routes'
import type { SessionSealKeys } from './session-crypto'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

let service: WhatsappService | undefined
let inbox: Inbox | undefined
let stopWakes: (() => void) | undefined

const offline: WhatsappLink = {
  connected: () => false,
  startPairing: () => Promise.reject(new Error('WhatsApp is off')),
  pairingCode: () => Promise.reject(new Error('WhatsApp is off')),
  disconnect: () => Promise.reject(new Error('WhatsApp is off')),
  forget: () => Promise.reject(new Error('WhatsApp is off')),
  subscribe: () => () => {},
}

/** The inbox, sealed with the session key; absent while the area is off. */
function whatsappInbox(settings: MexericaWhatsappSettings): Inbox | undefined {
  if (!whatsappReady(settings)) return undefined
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

  inbox ??= mongoInbox(() => keys)

  return inbox
}

/** The one service of this server copy, created when the area is ready. */
function whatsappService(settings: MexericaWhatsappSettings): WhatsappService | undefined {
  if (!whatsappReady(settings)) return undefined
  if (service) return service
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)
  const numbers = mongoNumberStore()

  service = new WhatsappService({
    dial: dialBridge(settings.bridgeUrl),
    token: settings.bridgeToken ?? '',
    vault: sealedSessionVault(mongoSealedRows(), () => keys),
    numbers,
    inbox: whatsappInbox(settings),
    botAlive,
    keepGroups: settings.keepGroups ?? true,
    log: (event, fields) => {
      const detail = fields ? JSON.stringify(fields) : ''

      console.info(`[mexerica-whatsapp] ${event} ${detail}`.trimEnd())
    },
    ...transcriptionServiceHooks(transcriptionWiring(settings)),
    store: whatsappMediaStore({
      ...transcriptionWiring(settings),
      settings: () => config.mexericaBotStorage,
      context: (storage) => storageContext(storage),
    }),
  })

  return service
}

/** What transcription needs of this area: its keys, its numbers and the bridge while linked. */
function transcriptionWiring(settings: MexericaWhatsappSettings) {
  let keys: SessionSealKeys | undefined

  return {
    keys: () => {
      keys ??= sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

      return keys
    },
    numbers: mongoNumberStore(),
    bridge: () => {
      try {
        return service?.bridge() ?? null
      } catch {
        return null
      }
    },
    log: (event: string) => console.info(`[mexerica-whatsapp] ${event}`),
  }
}

/**
 * Looks for wakes of every linked bot. With turns on, each wake runs the bot on its own runtime;
 * otherwise a wake is only recorded and the message stays in the inbox.
 */
function wakeWorker(settings: MexericaWhatsappSettings) {
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

  const numbers = mongoNumberStore()

  stopWakes ??= startWakeWorker({
    numbers,
    liveInboxId: async (botId) => (await liveInbox(keys, botId, false))?.id ?? null,
    holdFor: transcriptionWakeHold,
    log: (event) => {
      console.info(`[mexerica-whatsapp] ${event}`)
    },
    runTurn: turnsOn(settings)
      ? async (batch, leaseId) =>
          turnsOnFor(settings, batch.teamId) &&
          runWakeTurn(
            {
              runtime: botTurnRuntime,
              note: noteTurnRefusal(numbers),
              mcpUrl: settings.turnMcpUrl ?? '',
              keys: () => keys,
              log: (event) => console.info(`[mexerica-whatsapp] ${event}`),
            },
            batch,
            leaseId,
          )
      : undefined,
  })
}

/**
 * The routes, mounted once at boot. When the area is ready this also links to the bridge and
 * brings back every linked number; when it is off nothing starts.
 */
export function createWhatsappRoutes(settings = config.mexericaWhatsapp) {
  whatsappService(settings)?.start()
  if (whatsappReady(settings)) {
    wakeWorker(settings)
    startWhatsappTranscription(transcriptionWiring(settings))
  }
  const app = createMexericaWhatsappRoutes(settings, {
    numbers: mongoNumberStore(),
    link: () => whatsappService(settings) ?? offline,
    inbox: whatsappInbox(settings),
    replyList: mongoReplyList(),
    pictures: pictureReader(settings),
    ownBot: ownBotOf,
  })

  addWhatsappTranscriptionRoutes(app, {
    ...transcriptionWiring(settings),
    owned: ownedBy(ownBotOf),
  })

  return app
}

/** Profile pictures through the bridge, for the owner's screens; none while the area is off. */
function pictureReader(settings: MexericaWhatsappSettings) {
  if (!whatsappReady(settings)) return undefined
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

  return contactPictures({
    numbers: mongoNumberStore(),
    chatOf: async (botId, contactId) => (await replyTarget(keys, botId, contactId))?.chat ?? null,
    fetch: async (number, chat) => {
      const client = whatsappService(settings)?.bridge()

      if (!client?.features.has('contact.picture')) return null
      const target = { account: number.botId, generation: number.generation, chat }

      return client.request('contact.picture', target, 20_000)
    },
  })
}

/** The bot is still a live bot of its owner, and the owner still on its team. */
async function botAlive(number: WhatsappNumber): Promise<boolean> {
  return (
    isLiveBotOf(
      await getConversation(number.botId, number.ownerId, number.teamId),
      number.ownerId,
      number.teamId,
    ) && Boolean(await getTeamMembership(number.ownerId, number.teamId))
  )
}

function botToolDeps(settings: MexericaWhatsappSettings): BotToolDeps {
  const keys = () => sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

  return {
    ready: () => whatsappReady(settings),
    numbers: mongoNumberStore(),
    inbox: () => whatsappInbox(settings),
    target: (botId, contactId, inReplyTo, view) =>
      replyTarget(keys(), botId, contactId, inReplyTo, view),
    reserve: reserveReply,
    forget: forgetPace,
    send: async (params) => {
      const link = whatsappService(settings)

      if (!link) throw Object.assign(new Error('WhatsApp is off'), { code: 'bridge_unavailable' })

      return link.bridge().request('message.reply', params)
    },
  }
}

/** The bot's tools for its own WhatsApp; none while the area is off or the bot has no number. */
export function whatsappBotTools(ctx: PreviewToolContext, settings = config.mexericaWhatsapp) {
  return whatsappToolModule(botToolDeps(settings), ctx)
}

/** The turn's MCP, which the bot's runtime reaches; it answers only while turns are on. */
export function createWhatsappTurnRoutes(settings = config.mexericaWhatsapp) {
  return createTurnMcpRoutes(() =>
    turnsOn(settings)
      ? {
          ...botToolDeps(settings),
          inbox: () => whatsappInbox(settings),
          keys: () => sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious),
          botAlive,
          runtimeLive: async (claims) => {
            const runtime = await botTurnRuntime(claims)

            return (
              turnsOnFor(settings, claims.teamId) &&
              'runtimeId' in runtime &&
              runtime.runtimeId === claims.runtimeId
            )
          },
        }
      : undefined,
  )
}
