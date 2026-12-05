import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'

import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { authenticateToken, getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { BridgeError } from './bridge-client'
import { whatsappCapabilities, whatsappReady } from './capabilities'
import { readSettings, RISK_NOTICE_VERSION, settingsBody } from './settings'

import type { NumberStore, WhatsappNumber } from './numbers'
import type { PairingEvent } from './service-types'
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
  ownBot: (userId: string, teamId: string, botId: string) => Promise<boolean>
  /** Rechecked while a pairing stream is open: the same app session, still a member, still owner. */
  stillAllowed?: (access: StreamAccess) => Promise<boolean>
  now?: () => Date
}

export type StreamAccess = {
  token: string
  sessionId: string
  userId: string
  teamId: string
  botId: string
}

const riskBody = z.object({ version: z.number().int().positive() }).strict()
const codeBody = z.object({ phone: z.string().regex(/^\d{8,15}$/) }).strict()
const disconnectQuery = z.object({ local: z.enum(['true', 'false']).optional() })

/**
 * How a disconnect ended: `unlinked` when WhatsApp confirmed the logout; otherwise the number is
 * off here but the phone may still list the device, which the person removes on the phone.
 */
export type DisconnectResult = 'unlinked' | 'stopped' | 'forgotten' | 'already-off'

/** What the app sees of a number: never the session, the QR history or the full number. */
export function numberView(number: WhatsappNumber | null) {
  return {
    state: number?.state ?? 'off',
    maskedNumber: number?.maskedNumber ?? null,
    pairedAt: number?.pairedAt?.toISOString() ?? null,
    settings: readSettings(number?.settings),
    riskAccepted: number?.risk?.version === RISK_NOTICE_VERSION,
  }
}

/**
 * WhatsApp by bot, through the unofficial WhatsApp Web client. Only the bot's owner, signed in
 * to an app, reaches a bot's number; a CLI token, a bot or a task's run token cannot, so a bot
 * never links or configures itself. With the area off, every route answers as an older server.
 */
export function createMexericaWhatsappRoutes(
  settings: MexericaWhatsappSettings,
  deps: WhatsappRouteDeps,
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const now = deps.now ?? (() => new Date())
  const requireReady = createMiddleware(async (_c, next) => {
    if (!whatsappReady(settings)) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  const requireSession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Open the app to manage WhatsApp')
    }
    await next()
  })
  const owned = async (c: { get(key: 'userId'): string; req: { param(name: string): string } }) => {
    const teamId = c.req.param('teamId')
    const botId = c.req.param('botId')
    const userId = c.get('userId')

    if (!(await deps.ownBot(userId, teamId, botId))) {
      throw new AppError(404, 'not_found', 'Bot not found')
    }

    return { teamId, botId, userId }
  }
  const linked = () => {
    const link = deps.link()

    if (!link.connected()) {
      throw new AppError(503, 'whatsapp_unavailable', 'WhatsApp is not available right now')
    }

    return link
  }
  const bridgeFailure = (error: unknown): never => {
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

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireReady)
  app.get('/capabilities', (c) => c.json(whatsappCapabilities(settings)))
  app.use('/:teamId/*', requireSession, requireTeamMember())

  app.get('/:teamId/bots/:botId', async (c) => {
    const { botId } = await owned(c)

    return c.json(numberView(await deps.numbers.get(botId)))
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

    return c.json(numberView(number))
  })

  app.patch('/:teamId/bots/:botId/settings', zv('json', settingsBody), async (c) => {
    const { teamId, botId, userId } = await owned(c)
    const current = await deps.numbers.ensure({ botId, teamId, ownerId: userId })
    const number = await deps.numbers.update(botId, {
      settings: { ...readSettings(current.settings), ...c.req.valid('json') },
    })

    return c.json(numberView(number))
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

    return c.json(numberView(started))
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
          if (!(await allowed())) {
            await stream.writeSSE({ event: 'closed', data: '{"reason":"access"}' })
            break
          }
          for (const event of queue.splice(0)) {
            await stream.writeSSE({ event: event.type, data: JSON.stringify(event) })
            if (event.type === 'state' && event.state !== 'pairing') done = true
          }
          if (done) break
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
      c.json({ ...numberView(await deps.numbers.get(botId)), result })

    if (!number || number.state === 'off') return answer('already-off')
    const link = deps.link()

    if (!link.connected() && c.req.valid('query').local === 'true') {
      await link.forget(number)

      return answer('forgotten')
    }
    const { unlinked } = await linked().disconnect(number, false).catch(bridgeFailure)

    return answer(unlinked ? 'unlinked' : 'stopped')
  })

  return app
}

export const ownBotOf: WhatsappRouteDeps['ownBot'] = async (userId, teamId, botId) =>
  isLiveBotOf(await getConversation(botId, userId, teamId), userId, teamId)

/** The default recheck: the same live app session, team membership and bot ownership. */
export const stillAllowedOf =
  (ownBot: WhatsappRouteDeps['ownBot']) =>
  async ({ token, sessionId, userId, teamId, botId }: StreamAccess): Promise<boolean> => {
    const identity = await authenticateToken(token)

    return (
      identity?.user.id === userId &&
      'sessionId' in identity &&
      identity.sessionId === sessionId &&
      Boolean(await getTeamMembership(userId, teamId)) &&
      (await ownBot(userId, teamId, botId))
    )
  }

export const defaultWhatsappSettings = () => config.mexericaWhatsapp
