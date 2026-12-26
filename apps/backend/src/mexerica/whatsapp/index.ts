/* eslint-disable max-lines -- the file was at the limit; host mode adds its wiring */
import { addDraftRoutes } from './draft-routes'
import { maskNumber } from './settings'
import { replyDrafts } from './reply-drafts'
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
import { hostInboxNoticeStore } from './host-inbox'
import { describedMedia, hostTranscribes, hostTranscriptWriter, noticeTarget } from './host-media'
import { HostWhatsappService } from './host-service'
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
import { whatsappSuspended } from './suspension'
import { runWakeTurn } from './wake-turn'
import { replyMedia, SEND_FILE_TIMEOUT_MS, stageFile } from './reply-media'
import { forgetPace, reserveReply } from './reply-pace'
import { mongoSealedRows } from './session-rows'
import { sealedSessionVault } from './session-vault'

import type { HostMessageContent } from './host-inbox'
import type { Inbox } from './inbox'
import type { WhatsappNumber } from './numbers'
import type { BotToolDeps } from './reply-send'
import type { WhatsappLink } from './routes'
import type { SessionSealKeys } from './session-crypto'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

let service: WhatsappService | undefined
let hostService: HostWhatsappService | undefined
let hostNotices: ReturnType<typeof hostInboxNoticeStore> | undefined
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
  if (!whatsappReady(settings) || settings.host) return undefined
  const keys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

  inbox ??= mongoInbox(() => keys)

  return inbox
}

/** The one service of this server copy, created when the area is ready. */
function whatsappService(settings: MexericaWhatsappSettings): WhatsappService | undefined {
  if (!whatsappReady(settings) || settings.host) return undefined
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
    suspended: whatsappSuspended,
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

/**
 * The notice store, reading content back from the bot computer only when a screen or the
 * bot's tools ask for those messages. One per process; the reader reaches the bridge
 * through the host service, which is created after the store.
 */
function noticesFor(settings: MexericaWhatsappSettings) {
  return hostInboxNoticeStore(async (botId, chatKey, waIds) => {
    const empty = new Map()
    const number = await mongoNumberStore().get(botId)
    const client = number ? await whatsappHostService(settings)?.bridgeFor(botId) : null

    if (!number || !client) return empty
    const answer = (await client.request(
      'inbox.read',
      { account: botId, generation: number.generation, chatKey, ids: waIds },
      10_000,
    )) as { items?: unknown }
    const items = Array.isArray(answer.items) ? answer.items : []
    const content = new Map<string, HostMessageContent>()

    waIds.forEach((waId, index) => {
      const item = items[index] as Record<string, unknown> | null | undefined

      if (!item) return
      content.set(waId, {
        ...(typeof item.chat === 'string' && item.chat.endsWith('@s.whatsapp.net')
          ? { maskedNumber: maskNumber(item.chat) }
          : {}),
        ...(typeof item.text === 'string' ? { text: item.text } : {}),
        ...(typeof item.pushName === 'string' ? { senderName: item.pushName } : {}),
        ...(item.media && typeof item.media === 'object' ? { media: item.media as never } : {}),
        ...(typeof item.transcript === 'string' ? { transcript: item.transcript } : {}),
      })
    })

    return content
  })
}

/** The host-way service (MEP-397), created when the area is on and host mode is set. */
function whatsappHostService(settings: MexericaWhatsappSettings): HostWhatsappService | undefined {
  if (!whatsappReady(settings) || !settings.host) return undefined
  if (hostService) return hostService
  hostNotices ??= noticesFor(settings)
  hostService = new HostWhatsappService({
    numbers: mongoNumberStore(),
    notices: hostNotices,
    botAlive,
    suspended: whatsappSuspended,
    log: (event, fields) => {
      const detail = fields ? JSON.stringify(fields) : ''

      console.info(`[mexerica-whatsapp] ${event} ${detail}`.trimEnd())
    },
    ...hostMediaHooks(settings),
  })

  return hostService
}

/** The media hooks of host mode; without a session key nothing is queued to be transcribed. */
function hostMediaHooks(settings: MexericaWhatsappSettings) {
  const wiring = transcriptionWiring(settings)
  const hooks = transcriptionServiceHooks(wiring)
  const save = whatsappMediaStore({
    ...wiring,
    settings: () => config.mexericaBotStorage,
    context: (storage) => storageContext(storage),
  })

  return {
    onAccountState: hooks.onAccountState,
    transcribe: async (...[number, event]: Parameters<typeof hooks.transcribe>) => {
      const bridge = settings.sessionKey ? await wiring.bridge(number.botId) : null

      // A component that cannot keep the text is not given a file to pay for.
      if (bridge && hostTranscribes(bridge)) await hooks.transcribe(number, event)
    },
    store: async (...[number, event]: Parameters<typeof save>) => {
      const bridge = config.mexericaBotStorage.enabled ? await wiring.bridge(number.botId) : null

      if (bridge) await save(number, await describedMedia(bridge, number, event))
    },
  }
}

/** The host service as the routes' link: shared pairing seam, host notices as its inbox. */
function hostLink(settings: MexericaWhatsappSettings) {
  const svc = whatsappHostService(settings)

  if (!svc) return undefined

  return {
    connected: () => Boolean(svc),
    startPairing: (number: WhatsappNumber) => svc.startPairing(number),
    pairingCode: (botId: string, generation: number, phone: string) =>
      svc.pairingCode(botId, generation, phone),
    disconnect: (number: WhatsappNumber, wipe: boolean) => svc.disconnect(number, wipe),
    forget: (number: WhatsappNumber) => svc.forget(number),
    subscribe: (botId: string, generation: number, listener: (event: never) => void) =>
      svc.subscribe(botId, generation, listener as never),
  }
}

/** What transcription needs of this area: its keys, its numbers and the bridge while linked. */
function transcriptionWiring(settings: MexericaWhatsappSettings) {
  let keys: SessionSealKeys | undefined
  const numbers = mongoNumberStore()
  const hostBridge = async (botId: string) =>
    (await whatsappHostService(settings)?.mediaBridge(botId)) ?? null

  return {
    keys: () => {
      keys ??= sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)

      return keys
    },
    numbers,
    bridge: settings.host
      ? hostBridge
      : () => {
          try {
            return service?.bridge() ?? null
          } catch {
            return null
          }
        },
    ...(settings.host
      ? {
          target: noticeTarget,
          write: hostTranscriptWriter({ numbers, bridge: hostBridge }),
          sends: hostTranscribes,
        }
      : {}),
    log: (event: string) => console.info(`[mexerica-whatsapp] ${event}`),
  }
}

/**
 * Looks for wakes of every linked bot. With turns on, each wake runs the bot on its own runtime;
 * otherwise a wake is only recorded and the message stays in the inbox.
 */
function wakeWorker(settings: MexericaWhatsappSettings) {
  const sealKeys = () => sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)
  const numbers = mongoNumberStore()
  let notices: ReturnType<typeof hostInboxNoticeStore> | undefined

  if (settings.host) {
    hostNotices ??= noticesFor(settings)
    notices = hostNotices
  }

  stopWakes ??= startWakeWorker({
    numbers,
    suspended: whatsappSuspended,
    liveInboxId: notices
      ? (botId) => notices.liveId(botId)
      : async (botId) => (await liveInbox(sealKeys(), botId, false))?.id ?? null,
    holdFor: transcriptionWakeHold,
    log: (event) => {
      console.info(`[mexerica-whatsapp] ${event}`)
    },
    runTurn:
      turnsOn(settings) && Boolean(settings.sessionKey)
        ? async (batch, leaseId) =>
            turnsOnFor(settings, batch.teamId) &&
            runWakeTurn(
              {
                runtime: botTurnRuntime,
                note: noteTurnRefusal(numbers),
                mcpUrl: settings.turnMcpUrl ?? '',
                keys: sealKeys,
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
  whatsappHostService(settings)?.start()
  if (whatsappReady(settings)) {
    wakeWorker(settings)
    startWhatsappTranscription(transcriptionWiring(settings))
  }
  const app = createMexericaWhatsappRoutes(settings, {
    numbers: mongoNumberStore(),
    link: () => hostLink(settings) ?? whatsappService(settings) ?? offline,
    inbox: settings.host ? hostNoticesInbox(settings) : whatsappInbox(settings),
    replyList: mongoReplyList(),
    pictures: pictureReader(settings),
    ownBot: ownBotOf,
    hostReady: whatsappHostService(settings)
      ? async (bot) => (await whatsappHostService(settings)?.hostReady(bot)) === true
      : undefined,
  })

  addDraftRoutes(app, ownedBy(ownBotOf), botToolDeps(settings))

  // Without a session key, host mode cannot seal the queue: the choice is not offered.
  if (!settings.host || settings.sessionKey) {
    addWhatsappTranscriptionRoutes(app, {
      ...transcriptionWiring(settings),
      owned: ownedBy(ownBotOf),
    })
  }

  return app
}

/** The notice inbox as the routes' store; only while host mode is on. */
function hostNoticesInbox(settings: MexericaWhatsappSettings) {
  if (!whatsappReady(settings) || !settings.host) return undefined
  hostNotices ??= noticesFor(settings)

  return {
    contacts: (...args: Parameters<Inbox['contacts']>) => hostNotices!.contacts(...args),
    contact: (...args: Parameters<Inbox['contact']>) => hostNotices!.contact(...args),
    messages: (...args: Parameters<Inbox['messages']>) => hostNotices!.messages(...args),
    update: (botId: string, contactId: string, patch: { marked?: boolean; read?: true }) =>
      hostNotices!.update(botId, contactId, patch),
    forget: async (botId: string, contactId: string) => {
      const forgotten = await hostNotices!.forget(botId, contactId)

      // Not waited for: with the computer away, the sweep asks again.
      if (forgotten)
        void whatsappHostService(settings)
          ?.tidy(botId)
          .catch(() => undefined)

      return forgotten
    },
    wipe: (botId: string, generation: number) => hostNotices!.wipe(botId, generation),
    keepSent: async (
      botId: string,
      contactId: string,
      sent: Parameters<NonNullable<typeof hostNotices>['keepSent']>[2],
    ) => {
      const kept = await hostNotices!.keepSent(botId, contactId, sent)

      if (kept && sent.id) {
        const number = await mongoNumberStore().get(botId)
        const chatKey = await hostNotices!.chatKeyOf(botId, contactId)
        const client = number ? await whatsappHostService(settings)?.bridgeFor(botId) : null

        if (number && chatKey && client) {
          await client
            .request('inbox.keepSent', {
              account: botId,
              generation: number.generation,
              chatKey,
              id: sent.id,
              text: sent.text,
              at: Math.floor(sent.at.getTime() / 1000),
            })
            .catch(() => undefined)
        }
      }

      return kept
    },
  }
}

/** Profile pictures through the bridge, for the owner's screens; none while the area is off. */
function pictureReader(settings: MexericaWhatsappSettings) {
  if (!whatsappReady(settings) || settings.host) return undefined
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

  if (settings.host) {
    hostNotices ??= noticesFor(settings)

    return {
      ready: () => whatsappReady(settings),
      drafts: replyDrafts(
        undefined,
        async (botId) => (await whatsappHostService(settings)?.bridgeFor(botId)) ?? null,
      ),
      ownerLive: botAlive,
      suspended: whatsappSuspended,
      numbers: mongoNumberStore(),
      inbox: () => hostNoticesInbox(settings) as never,
      target: (botId, contactId, inReplyTo, view) =>
        hostNotices!.replyTargetHost(botId, contactId, inReplyTo, view) as never,
      reserve: reserveReply,
      forget: forgetPace,
      send: async (params, verify) => {
        const client = await whatsappHostService(settings)?.bridgeFor(params.account)

        if (!client) {
          throw Object.assign(new Error('the bot computer is off'), { code: 'host_offline' })
        }
        if (!params.chatKey) {
          throw Object.assign(new Error('no chat on this computer'), { code: 'unknown_chat' })
        }

        if (verify && !(await verify())) {
          throw Object.assign(new Error('Review required'), { code: 'stale' })
        }
        const to = {
          account: params.account,
          generation: params.generation,
          chatKey: params.chatKey,
          ...(params.quote ? { quote: params.quote } : {}),
        }

        return params.file
          ? client.request(
              'message.fileTo',
              { ...to, token: params.file.token, ...(params.text ? { caption: params.text } : {}) },
              SEND_FILE_TIMEOUT_MS,
            )
          : client.request('message.replyTo', { ...to, text: params.text })
      },
      file: replyMedia({
        context: () => (config.mexericaBotStorage.enabled ? storageContext() : null),
        bridge: async (botId) => (await whatsappHostService(settings)?.mediaBridge(botId)) ?? null,
      }),
      stage: async (number, file) => {
        const client = await whatsappHostService(settings)?.bridgeFor(number.botId)

        if (!client) throw new Error('the bot computer is off')

        return stageFile(client, number, file)
      },
    }
  }

  return {
    ready: () => whatsappReady(settings),
    ownerLive: botAlive,
    drafts: replyDrafts(whatsappReady(settings) ? keys() : undefined),
    suspended: whatsappSuspended,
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
    turnsOn(settings) && Boolean(settings.sessionKey)
      ? {
          ...botToolDeps(settings),
          inbox: () =>
            (settings.host ? hostNoticesInbox(settings) : whatsappInbox(settings)) as never,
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
