// Where a person sends or dismisses a report card (MEP-991), announced on
// /agent/mexerica-support/capabilities. Only a signed-in app session reaches these, so a Bot can
// never send its own report.
// A server that does not take reports answers 404, and the app shows nothing new.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { supportChatAvailable, supportTicketsAvailable } from '@/config/mexerica-support-tickets'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { MAX_REPORT_IMAGES, reportImage } from './image'
import { linearIssueCreator } from './issue'
import { maskReport } from './mask'
import { requireSignedInPerson } from './session'
import { mongoSupportReportStore } from './store'
import { LIMITS, REPORT_MAX_BYTES } from './tools'
import { cardView, PLATFORMS, reportClient } from './view'

import type { CreateIssue } from './issue'
import type { SupportReport, SupportReportStore } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

/**
 * The card version this server draws; an app draws the card only from version 1 up. Version 2
 * takes screenshots with a send and returns where a sent report stands. Version 3 cleans the
 * report with the rules every error report shares (packages/redaction). Version 4 takes the
 * person's edited title, description and steps with a send.
 */
export const SUPPORT_TICKETS_VERSION = 4

/** The support chat this server answers; an app shows the chat only from version 1 up. */
export const SUPPORT_CHAT_VERSION = 1

export type SupportRouteDeps = {
  store: SupportReportStore
  available: () => boolean
  /** Whether people can also write to the team here (support-chat). */
  chatAvailable: () => boolean
  createIssue: CreateIssue
  now: () => Date
}

const liveDeps: SupportRouteDeps = {
  store: mongoSupportReportStore,
  available: () => supportTicketsAvailable(config.mexericaSupportTickets),
  chatAvailable: () => supportChatAvailable(config.mexericaSupportTickets, config.mexericaGestao),
  createIssue: (report) => linearIssueCreator(config.mexericaSupportTickets.linear)(report),
  now: () => new Date(),
}

/** Base64 of a 1 MB report, at most. */
const IMAGE_MAX_CHARS = Math.ceil(REPORT_MAX_BYTES / 3) * 4

const sendBody = z.strictObject({
  platform: z.enum(PLATFORMS).optional(),
  images: z.array(z.string().max(IMAGE_MAX_CHARS)).max(MAX_REPORT_IMAGES).optional(),
  title: z.string().trim().min(LIMITS.title[0]).max(LIMITS.title[1]).optional(),
  description: z.string().trim().min(LIMITS.description[0]).max(LIMITS.description[1]).optional(),
  steps: z.string().trim().min(LIMITS.steps[0]).max(LIMITS.steps[1]).optional(),
})

export function createSupportTicketRoutes(overrides: Partial<SupportRouteDeps> = {}) {
  const deps = { ...liveDeps, ...overrides }
  const app = new Hono<{ Variables: AuthVariables }>()
  const available = () => {
    if (!deps.available())
      throw new AppError(404, 'mexerica_support_disabled', 'This server does not take reports')
  }

  async function mine(userId: string, id: string): Promise<SupportReport> {
    const report = await deps.store.get(id)

    if (!report || report.userId !== userId || report.origin === 'moderation')
      throw new AppError(404, 'not_found', 'Report not found')

    return report
  }

  function stillOpen(report: SupportReport, now: Date) {
    if (report.status !== 'proposed')
      throw new AppError(409, 'support_report_decided', 'This report was already decided')
    if (report.expiresAt <= now)
      throw new AppError(410, 'support_report_expired', 'This card expired: nothing was sent')
  }

  app.use('/mexerica-support/*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  app.get('/mexerica-support/capabilities', (c) =>
    c.json({
      ...(deps.available() ? { supportTickets: SUPPORT_TICKETS_VERSION } : {}),
      ...(deps.chatAvailable() ? { supportChat: SUPPORT_CHAT_VERSION } : {}),
    }),
  )

  app.get('/mexerica-support/reports/:id', requireSignedInPerson, async (c) => {
    available()
    const report = await mine(c.get('userId'), c.req.param('id'))

    return c.json(cardView(report, deps.now()))
  })

  app.post('/mexerica-support/reports/:id/dismiss', requireSignedInPerson, async (c) => {
    available()
    const userId = c.get('userId')
    const now = deps.now()
    const report = await mine(userId, c.req.param('id'))

    stillOpen(report, now)
    const dismissed = await deps.store.decide(
      report._id.toHexString(),
      userId,
      'dismissed',
      {},
      now,
    )

    if (!dismissed)
      throw new AppError(409, 'support_report_decided', 'This report was already decided')
    logEvent('info', 'mexerica.support_ticket.dismissed', { report_id: c.req.param('id') })

    return c.json(cardView(dismissed, now))
  })

  app.post('/mexerica-support/reports/:id/send', requireSignedInPerson, async (c) => {
    available()
    const body = sendBody.safeParse(await c.req.json().catch(() => ({})))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const userId = c.get('userId')
    const now = deps.now()
    const report = await mine(userId, c.req.param('id'))

    stillOpen(report, now)
    const facts = {
      ...(reportClient(c.req.header('X-Atlas-Client'))
        ? { client: reportClient(c.req.header('X-Atlas-Client')) }
        : {}),
      ...(body.data.platform ? { platform: body.data.platform } : {}),
    }
    const images = (body.data.images ?? []).map(reportImage)

    if (images.some((image) => image === null))
      throw new AppError(400, 'support_report_image', 'Screenshots go as JPEG images only')
    const kept = images as Buffer[]
    const edited = { ...report }

    if (body.data.title !== undefined) edited.title = body.data.title
    if (body.data.description !== undefined) edited.description = body.data.description
    if (body.data.steps !== undefined) {
      if (body.data.steps) edited.steps = body.data.steps
      else delete edited.steps
    }
    const cleaned = maskReport(edited)
    const size =
      Buffer.byteLength(JSON.stringify({ ...cleaned, ...facts })) +
      kept.reduce((sum, image) => sum + image.length, 0)

    if (size > REPORT_MAX_BYTES)
      throw new AppError(413, 'support_report_too_large', 'This report is over 1 MB')
    const quota = await deps.store.consumeQuota(userId, now)

    if (!quota.ok) {
      c.header(
        'Retry-After',
        String(Math.max(1, Math.ceil((quota.retryAt.getTime() - now.getTime()) / 1000))),
      )
      throw new AppError(
        429,
        quota.reason === 'interval' ? 'support_report_too_soon' : 'support_report_daily_limit',
        quota.reason === 'interval'
          ? 'One report every 5 minutes: try again in a moment'
          : 'Up to 5 reports a day: try again tomorrow',
      )
    }
    const id = report._id.toHexString()
    const { title, description, steps } = cleaned
    const stepsFact: { steps?: string } = {}

    if (steps) stepsFact.steps = steps
    else if (body.data.steps === '') stepsFact.steps = ''

    await deps.store.saveImages(report, kept, now)
    const sent = await deps.store
      .decide(
        id,
        userId,
        'new',
        {
          ...facts,
          title,
          description,
          ...stepsFact,
          ...(kept.length ? { images: kept.length } : {}),
        },
        now,
      )
      .catch(async (error: unknown) => {
        await deps.store.dropImages(id).catch(() => {})
        throw error
      })

    if (!sent) {
      await deps.store.dropImages(id).catch(() => {})
      throw new AppError(409, 'support_report_decided', 'This report was already decided')
    }
    if (kept.length)
      await deps.store.keepImages(id).catch(() => {
        logEvent('warn', 'mexerica.support_ticket.images_not_kept', { report_id: id })
      })
    const issue = await deps.createIssue(sent).catch(() => ({ state: 'failed' as const }))

    await deps.store.setIssue(sent._id.toHexString(), issue).catch(() => {})
    logEvent('info', 'mexerica.support_ticket.sent', {
      report_id: sent._id.toHexString(),
      issue: issue.state,
      images: kept.length,
    })

    return c.json(cardView(sent, now))
  })

  return app
}
