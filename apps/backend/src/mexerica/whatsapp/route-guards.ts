import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { whatsappReady } from './capabilities'
import { vaultBot } from './session-vault'

import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export type OwnBot = (userId: string, teamId: string, botId: string) => Promise<boolean>

/**
 * The gates every WhatsApp route shares: signed in, the area ready (else a 404, as from an older
 * server), and under `/:teamId` an app session of a team member. A CLI token, a bot or a task's
 * run token never passes, so a bot never reaches its own number or inbox. `open` adds the routes
 * any signed-in person reaches, before the team gate.
 */
export function guardWhatsappRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  settings: MexericaWhatsappSettings,
  open: (app: Hono<{ Variables: AuthVariables }>) => void,
): void {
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

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireReady)
  open(app)
  app.use('/:teamId/*', requireSession, requireTeamMember())
}

/** The bot of the path, only for its owner; anyone else gets the 404 of a missing bot. */
export function ownedBy(ownBot: OwnBot) {
  return async (c: { get(key: 'userId'): string; req: { param(name: string): string } }) => {
    const teamId = c.req.param('teamId')
    const botId = c.req.param('botId')
    const userId = c.get('userId')

    // A session account is `<bot>#<attempt>`: only a bot id the bridge accepts gets a number.
    if (!vaultBot(botId) || !(await ownBot(userId, teamId, botId))) {
      throw new AppError(404, 'not_found', 'Bot not found')
    }

    return { teamId, botId, userId }
  }
}

export type Owned = ReturnType<typeof ownedBy>
