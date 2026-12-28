import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { createLinearIssue } from '../support-tickets/issue'
import { maskReportText } from '../support-tickets/mask'
import { requireSignedInPerson } from '../support-tickets/session'
import { mongoSupportReportStore } from '../support-tickets/store'

import { directPeer, moderationEnabled, readBlock, writeBlock } from './blocks'
import { saveReport } from './queue'
import { moderationReportsReady } from './readiness'
import { reportBody, validateTarget } from './targets'

import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

const path = '/mexerica-moderation'
const direct = `${path}/direct/:sessionId`
const blockBody = z.strictObject({ blocked: z.boolean() })
const unavailable = () =>
  new AppError(404, 'moderation_unavailable', 'This server does not offer this action')

export const moderationAlert = (reference: string) => ({
  title: '[Moderation] Content report',
  description: `Report: ${reference}`,
})

const liveDeps = {
  enabled: moderationEnabled,
  reports: moderationReportsReady as () => boolean | Promise<boolean>,
  pages: () => Boolean(config.mexericaPages),
  validateTarget,
  consumeQuota: (userId: string, now: Date) => mongoSupportReportStore.consumeQuota(userId, now),
  save: saveReport,
  announce: async (reference: string) => {
    await createLinearIssue(config.mexericaModeration.linear, moderationAlert(reference), reference)
  },
  readConversation: getReadableConversation,
  membership: getTeamMembership,
  readBlock,
  writeBlock,
  now: () => new Date(),
}

export function createModerationRoutes(
  verifiedTeam: (c: Context<Env>) => Promise<string | undefined>,
  overrides: Partial<typeof liveDeps> = {},
) {
  const deps = { ...liveDeps, ...overrides }
  const app = new Hono<Env>()
  const reports = async () => deps.enabled() && (await deps.reports())

  app.use(`${path}/*`, requireSignedInPerson, async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })
  app.get(`${path}/capabilities`, async (c) => {
    const available = await reports()

    return c.json({
      reports: available,
      pages: available && deps.pages(),
      blocks: deps.enabled(),
    })
  })

  app.post(`${path}/reports`, bodyLimit({ maxSize: 4096 }), async (c) => {
    if (!(await reports())) throw unavailable()
    const body = reportBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid report')
    const { target, reason } = body.data

    if (target.kind === 'page' && !deps.pages()) throw unavailable()
    const userId = c.get('userId')
    const teamId = target.kind === 'page' ? undefined : await verifiedTeam(c)
    const checked =
      target.kind === 'page' ? null : await deps.validateTarget(target, userId, teamId)
    const now = deps.now()
    const quota = await deps.consumeQuota(userId, now)

    if (!quota.ok) {
      c.header(
        'Retry-After',
        String(Math.max(1, Math.ceil((quota.retryAt.getTime() - now.getTime()) / 1000))),
      )
      throw new AppError(429, 'moderation_rate_limit', 'Too many reports. Try again later.')
    }
    const evidence = checked ?? (await deps.validateTarget(target, userId, teamId))
    const saved = await deps.save(
      { ...evidence, userId, teamId: teamId ?? '', reason: maskReportText(reason) },
      now,
    )

    await deps.announce(saved).catch(() => {})

    return c.json({ received: true }, 201)
  })

  const scope = async (c: Context<Env>, sessionId: string) => {
    if (!deps.enabled()) throw unavailable()
    const teamId = await verifiedTeam(c)
    const userId = c.get('userId')
    const channel = teamId ? await deps.readConversation(sessionId, userId, teamId) : null
    const memberId = channel ? directPeer(channel, userId) : undefined

    if (
      !teamId ||
      channel?.teamId !== teamId ||
      !memberId ||
      !(await deps.membership(memberId, teamId))
    )
      throw new AppError(404, 'moderation_direct_not_found', 'Direct conversation not found')

    return { teamId, userId, memberId }
  }

  app.get(direct, async (c) => {
    const { teamId, userId, memberId } = await scope(c, c.req.param('sessionId'))

    return c.json({ memberId, blocked: await deps.readBlock(teamId, userId, memberId) })
  })
  app.put(direct, bodyLimit({ maxSize: 256 }), async (c) => {
    const body = blockBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid block action')
    const { teamId, userId, memberId } = await scope(c, c.req.param('sessionId'))
    const { blocked } = body.data

    await deps.writeBlock(teamId, userId, memberId, blocked)

    return c.json({ memberId, blocked })
  })

  return app
}
