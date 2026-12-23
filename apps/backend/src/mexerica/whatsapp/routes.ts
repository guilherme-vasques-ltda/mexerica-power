import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'

import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { BridgeError } from './bridge-client'
import { whatsappCapabilities } from './capabilities'
import { addInboxRoutes } from './inbox-routes'
import { replyLimitsOf } from './reply-limits'
import { guardWhatsappRoutes, ownedBy } from './route-guards'
import {
  chosenRetentionOf,
  readSettings,
  retentionOf,
  RISK_NOTICE_VERSION,
  settingsBody,
} from './settings'
import { stillAllowedOf } from './stream-access'

import type { ContactPictures } from './contact-pictures'
import type { InboxRoutesStore } from './inbox-routes'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { ReplyList } from './reply-list'
import type { PairingEvent } from './service-types'
import type { StreamAccess } from './stream-access'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'
import type { AuthVariables } from '@/middleware/auth'

/** What the routes need from the WhatsApp service; the real one is `WhatsappService`. */
export type WhatsappLink = {
  connected(): boolean
  startPairing(number: WhatsappNumber): Promise<WhatsappNumber>
  pairingCode(botId: string, generation: number, phone: string): Promise<string>
  disconnect(number: WhatsappNumber, wipe: boolean): Promise<{ unlinked: boolean }>
  forget(number: WhatsappNumber): Promise<void>
  subscribe(botId: string, generation: number, listener: (event: PairingEvent) => void): () => void
}

export type WhatsappRouteDeps = {
  numbers: NumberStore
  link: () => WhatsappLink
  inbox?: InboxRoutesStore
  replyList?: ReplyList
  pictures?: ContactPictures
  ownBot: (userId: string, teamId: string, botId: string) => Promise<boolean>
  /** Rechecked while a pairing stream is open: the same app session, still a member, still owner. */
  stillAllowed?: (access: StreamAccess) => Promise<boolean>
  /** With the bridge on the bot's computer: whether that computer runs it now. */
  hostReady?: (bot: { botId: string; ownerId: string; teamId: string }) => Promise<boolean>
  now?: () => Date
}

/** The bot's computer is away or has no bridge: the person moves the Bot, no retry helps. */
const HOST_MISSING = new Set(['host_offline', 'capability_missing'])

const riskBody = z.object({ version: z.number().int().positive() }).strict()
const codeBody = z.object({ phone: z.string().regex(/^\d{8,15}$/) }).strict()
const disconnectQuery = z.object({ local: z.enum(['true', 'false']).optional() })

/**
 * How a disconnect ended: `unlinked` when WhatsApp confirmed the logout; otherwise the number is
 * off here but the phone may still list the device, which the person removes on the phone.
 */
export type DisconnectResult = 'unlinked' | 'stopped' | 'forgotten' | 'already-off'

/**
 * What the app sees of a number: never the session, the QR history or the full number. In host
 * mode it also says whether a retention was picked, since none is applied before that.
 */
export function numberView(number: WhatsappNumber | null, host = false) {
  return {
    state: number?.state ?? 'off',
    maskedNumber: number?.maskedNumber ?? null,
    pairedAt: number?.pairedAt?.toISOString() ?? null,
    settings: {
      ...readSettings(number?.settings),
      retentionDays: retentionOf(number),
      ...(host ? { retentionChosen: chosenRetentionOf(number) !== null } : {}),
      replyLimits: replyLimitsOf(number),
      botReadsHistory: number?.botReadsHistory === true,
    },
    riskAccepted: number?.risk?.version === RISK_NOTICE_VERSION,
    turnRefusal: number?.turnRefusal
      ? { reason: number.turnRefusal.reason, at: number.turnRefusal.at.toISOString() }
      : null,
  }
}

/**
 * WhatsApp by bot, through the unofficial WhatsApp Web client. Only the bot's owner, signed in
 * to an app, reaches a bot's number; a CLI token, a bot or a task's run token cannot, so a bot
 * never links or configures itself. With the area off, every route answers as an older server.
 */
export { stillAllowedOf }
export type { StreamAccess }

export function createMexericaWhatsappRoutes(
  settings: MexericaWhatsappSettings,
  deps: WhatsappRouteDeps,
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const now = deps.now ?? (() => new Date())
  const owned = ownedBy(deps.ownBot)
  const linked = () => {
    const link = deps.link()

    if (!link.connected()) {
      throw new AppError(503, 'whatsapp_unavailable', 'WhatsApp is not available right now')
    }

    return link
  }
  const bridgeFailure = (error: unknown): never => {
    if (error instanceof BridgeError && HOST_MISSING.has(error.code)) {
      throw new AppError(
        409,
        'whatsapp_host_unavailable',
        'WhatsApp runs on the computer of this Bot: move it to a computer with Mexerica Desktop open',
      )
    }
    if (error instanceof BridgeError) {
      throw new AppError(502, 'whatsapp_failed', 'WhatsApp did not answer; try again')
    }
    throw error
  }

  /** The number while its pairing window is open; an expired window is closed on the spot. */
  const openPairing = async (botId: string) => {
    const number = await deps.numbers.get(botId)

    if (number?.state !== 'pairing') throw new AppError(409, 'not_pairing', 'Start linking first')
    if (!number.pairingUntil || number.pairingUntil.getTime() <= now().getTime()) {
      await deps
        .link()
        .disconnect(number, false)
        .catch(() => {})
      throw new AppError(409, 'pairing_expired', 'Linking took too long; start again')
    }

    return number
  }

  guardWhatsappRoutes(app, settings, (open) => {
    open.get('/capabilities', (c) =>
      c.json(whatsappCapabilities(settings, { stored: config.mexericaBotStorage.enabled })),
    )
  })

  app.get('/:teamId/bots/:botId', async (c) => {
    const { teamId, botId, userId } = await owned(c)
    const view = numberView(await deps.numbers.get(botId), settings.host)
    const hostReady = await deps.hostReady?.({ botId, ownerId: userId, teamId })

    return c.json(hostReady === undefined ? view : { ...view, hostReady })
  })

  app.post('/:teamId/bots/:botId/risk', zv('json', riskBody), async (c) => {
    const { teamId, botId, userId } = await owned(c)

    if (c.req.valid('json').version !== RISK_NOTICE_VERSION) {
      throw new AppError(409, 'risk_notice_outdated', 'Read the current notice first')
    }
    await deps.numbers.ensure({ botId, teamId, ownerId: userId })
    const number = await deps.numbers.update(botId, {
      risk: { version: RISK_NOTICE_VERSION, acceptedAt: now() },
    })

    return c.json(numberView(number, settings.host))
  })

  app.patch('/:teamId/bots/:botId/settings', zv('json', settingsBody), async (c) => {
    const { teamId, botId, userId } = await owned(c)

    await deps.numbers.ensure({ botId, teamId, ownerId: userId })
    const { retentionDays, replyLimits, botReadsHistory, ...settings } = c.req.valid('json')
    const number = await deps.numbers.setChoices(botId, {
      settings,
      replyLimits,
      retentionDays,
      botReadsHistory,
    })

    return c.json(numberView(number, settings.host))
  })

  app.post('/:teamId/bots/:botId/pair', async (c) => {
    const { teamId, botId, userId } = await owned(c)
    const number = await deps.numbers.ensure({ botId, teamId, ownerId: userId })

    if (number.risk?.version !== RISK_NOTICE_VERSION) {
      throw new AppError(409, 'risk_notice_required', 'Accept the notice before linking')
    }
    if (number.state === 'connected' || number.state === 'reconnecting') {
      throw new AppError(409, 'already_linked', 'Disconnect the current number first')
    }
    const started = await linked().startPairing(number).catch(bridgeFailure)

    return c.json(numberView(started, settings.host))
  })

  app.post('/:teamId/bots/:botId/pair/code', zv('json', codeBody), async (c) => {
    const { botId } = await owned(c)

    const { generation } = await openPairing(botId)
    const code = await linked()
      .pairingCode(botId, generation, c.req.valid('json').phone)
      .catch(bridgeFailure)

    return c.json({ code })
  })

  // The QR and state changes while linking; the QR never leaves this stream.
  app.get('/:teamId/bots/:botId/pair/events', async (c) => {
    const { teamId, botId, userId } = await owned(c)
    const link = linked()
    const number = await openPairing(botId)
    const access: StreamAccess = {
      token: c.get('authToken'),
      sessionId: c.get('sessionId') ?? '',
      userId,
      teamId,
      botId,
    }
    const allowed = () =>
      (deps.stillAllowed ?? stillAllowedOf(deps.ownBot))(access).catch(() => false)
    const closesIn = Math.max(0, (number.pairingUntil?.getTime() ?? 0) - now().getTime())

    return streamSSE(c, async (stream) => {
      let done = false
      let wake: () => void = () => {}
      const expiry = setTimeout(() => {
        done = true
        wake()
      }, closesIn)
      const queue: PairingEvent[] = []
      const stop = link.subscribe(botId, number.generation, (event) => {
        queue.push(event)
        wake()
      })

      stream.onAbort(() => {
        done = true
        wake()
      })
      try {
        while (!done) {
          // Checked again before every event, so no QR leaves after access or the window ends.
          if (!(await allowed())) {
            await stream.writeSSE({ event: 'closed', data: '{"reason":"access"}' })
            break
          }
          if (done) break
          const event = queue.shift()

          if (event) {
            await stream.writeSSE({ event: event.type, data: JSON.stringify(event) })
            if (event.type === 'state' && event.state !== 'pairing') done = true
            continue
          }
          await new Promise<void>((resolve) => {
            wake = resolve
            setTimeout(resolve, 15_000)
          })
          if (!queue.length && !done) await stream.writeSSE({ event: 'ping', data: '{}' })
        }
      } finally {
        clearTimeout(expiry)
        stop()
      }
    })
  })

  // Without the bridge, `?local=true` turns the number off here only; the answer says so.
  app.delete('/:teamId/bots/:botId', zv('query', disconnectQuery), async (c) => {
    const { botId } = await owned(c)
    const number = await deps.numbers.get(botId)
    const answer = async (result: DisconnectResult) =>
      c.json({ ...numberView(await deps.numbers.get(botId), settings.host), result })

    if (!number || number.state === 'off') return answer('already-off')
    const link = deps.link()

    if (!link.connected() && c.req.valid('query').local === 'true') {
      await link.forget(number)

      return answer('forgotten')
    }
    const { unlinked } = await linked().disconnect(number, false).catch(bridgeFailure)

    return answer(unlinked ? 'unlinked' : 'stopped')
  })
  addInboxRoutes(app, {
    inbox: deps.inbox,
    owned,
    replyList: deps.replyList,
    pictures: deps.pictures,
  })

  return app
}

export const ownBotOf: WhatsappRouteDeps['ownBot'] = async (userId, teamId, botId) =>
  isLiveBotOf(await getConversation(botId, userId, teamId), userId, teamId)

export const defaultWhatsappSettings = () => config.mexericaWhatsapp
