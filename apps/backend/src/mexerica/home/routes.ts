// The apps' home (MEP-413), mounted at /teams/:teamId/mexerica-home: each person's Sessions,
// folders that group their Bots, and a read-only calendar of scheduled automations. Announced on
// /capabilities; a server without them answers 404 and the apps keep the plain Bots list.
// Loops (MEP-994) live under /loops while they are switched on.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { listTriggers } from '@/lib/agent/trigger-service/read'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'

import { config } from '@/config'
import { areaOn } from '../personal-areas-tools/gate'
import { hasPersonalReadRoutines } from '../automation-permissions/personal-context'
import { createPersonalReadRoutes } from '../automation-permissions/personal-routes'
import { createAutomationPermissionRoutes } from '../automation-permissions/routes'
import { createHeldMessageRoutes } from '../held-messages/routes'
import { createGoalRoutes } from '../goals/routes'
import { createLoopRoutes } from '../loops/routes'
import { createWorkUsageRoutes } from '../work-usage/routes'
import { createPlaceAutomationRoutes } from '../place-automations/routes'
import { createScheduledCheckRoutes } from '../scheduled-gate/once/routes'
import { createGateReadsRoutes } from '../scheduled-gate/reads/routes'

import { MAX_WINDOW_DAYS, automationRuns, calendarAutomation } from './automation-runs'
import { MAX_SECTIONS_BODY_BYTES, replaceSectionsSchema, serializeSections } from './sections'
import { mongoBotSectionsStore } from './sections-store'
import { buildStatusSummary } from './status-summary'

import type { CalendarTrigger } from './automation-runs'
import type { BotSectionsStore } from './sections-store'
import type { StatusReaders } from './status-summary'
import type { TeamAuthVariables } from '@/middleware/auth'

/** What this server supports: an app that finds a key missing hides that part. */
export const MEXERICA_HOME_CAPABILITIES = {
  botSections: 1,
  automationCalendar: 1,
  heldMessages: 1,
  statusSummary: 1,
  automationPermissions: 1,
} as const

/** The capabilities, with `loops` only while Loops are switched on and `gateReads` while checks by reads are. */
export const homeCapabilities = (
  loops: boolean,
  gateReads = false,
  scheduledChecks = false,
  places = false,
) => ({
  ...MEXERICA_HOME_CAPABILITIES,
  ...(loops ? { loops: 1 } : {}),
  ...(gateReads ? { gateReads: 1 } : {}),
  ...(scheduledChecks ? { scheduledChecks: 1 } : {}),
  ...(places ? { placeAutomations: 1 } : {}),
})

export type MexericaHomeDeps = {
  store: BotSectionsStore
  triggers: (scope: { userId: string; teamId: string }) => Promise<CalendarTrigger[]>
  now: () => Date
  loops: boolean
  gateReads: boolean
  scheduledChecks: boolean
  places: boolean
  statusReaders: Partial<StatusReaders>
  /** Read again once the summary is built: access lost meanwhile sends nothing. */
  stillMember: (userId: string, teamId: string) => Promise<boolean>
}

const liveDeps: MexericaHomeDeps = {
  store: mongoBotSectionsStore,
  triggers: (scope) => listTriggers(scope),
  now: () => new Date(),
  loops: config.mexericaLoops,
  gateReads: config.mexericaGateReads.enabled,
  scheduledChecks: config.mexericaScheduledChecks,
  places: config.mexericaPlaceAutomations,
  statusReaders: {},
  stillMember: async (userId, teamId) => Boolean(await getTeamMembership(userId, teamId)),
}

const sectionsBodyLimit = bodyLimit({
  maxSize: MAX_SECTIONS_BODY_BYTES,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The sections are too large')
  },
})

const DAY = 86_400_000
const windowSchema = z
  .object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
  })
  .transform(({ from, to }) => ({ from: new Date(from), to: new Date(to) }))
  .refine(({ from, to }) => to.getTime() > from.getTime(), { message: 'to must be after from' })
  .refine(({ from, to }) => to.getTime() - from.getTime() <= MAX_WINDOW_DAYS * DAY, {
    message: `The window is at most ${String(MAX_WINDOW_DAYS)} days`,
  })

export function createMexericaHomeRoutes(deps: Partial<MexericaHomeDeps> = {}) {
  const {
    store,
    triggers,
    now,
    loops,
    gateReads,
    scheduledChecks,
    places,
    statusReaders,
    stillMember,
  } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.get('/capabilities', async (c) =>
    c.json({
      ...homeCapabilities(loops, gateReads, scheduledChecks, places),
      ...(config.mexericaWorkUsage && c.get('sessionId') && !c.get('agentRun') && !c.get('cliToken')
        ? { workUsage: 1 }
        : {}),
      ...(config.mexericaGateReads.personalRoutineReads ||
      (c.get('sessionId') &&
        c.get('teamId') &&
        c.get('userId') &&
        (await hasPersonalReadRoutines(c.get('teamId'), c.get('userId')).catch(() => false)))
        ? { personalRoutineReads: 1 }
        : {}),
      ...(gateReads &&
      c.get('teamId') &&
      c.get('userId') &&
      config.mexericaGateReads.peopleDates &&
      areaOn(
        { userId: c.get('userId'), teamId: c.get('teamId'), server: config.auth.publicBaseUrl },
        'people',
      )
        ? { gatePeopleDates: 1 }
        : {}),
    }),
  )
  if (config.mexericaWorkUsage)
    app.route('/work-usage', createWorkUsageRoutes({ now, stillMember }))
  app.route('/held-messages', createHeldMessageRoutes())
  app.route('/automation-permissions', createAutomationPermissionRoutes())
  app.route('/personal-reads', createPersonalReadRoutes())
  if (loops) {
    app.route('/loops', createLoopRoutes())
    app.route('/goals', createGoalRoutes())
  }
  if (scheduledChecks) app.route('/scheduled-checks', createScheduledCheckRoutes())
  if (places) app.route('/place-automations', createPlaceAutomationRoutes())
  if (gateReads) app.route('/trigger-gate-reads', createGateReadsRoutes())

  app.get('/sections', async (c) =>
    c.json(serializeSections(await store.read(c.get('teamId'), c.get('userId')))),
  )

  app.put('/sections', sectionsBodyLimit, zv('json', replaceSectionsSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { expectedRevision, sections } = c.req.valid('json')
    const saved = await store.replace(teamId, userId, expectedRevision, sections, now())

    if (!saved) {
      throw new AppError(
        409,
        'bot_sections_changed',
        'Sections changed on another device; refresh and retry',
        serializeSections(await store.read(teamId, userId)),
      )
    }

    return c.json(serializeSections(saved))
  })

  app.get('/automation-runs', zv('query', windowSchema), async (c) => {
    const { from, to } = c.req.valid('query')
    const rows = (await triggers({ userId: c.get('userId'), teamId: c.get('teamId') })).filter(
      (row) => row.triggerType === 'cron' && row.cronExpression,
    )
    const { runs, truncated } = automationRuns(rows, from, to, now())

    return c.json({
      from: from.toISOString(),
      to: to.toISOString(),
      truncated,
      automations: rows.map(calendarAutomation),
      runs,
    })
  })

  // For a person in the app only: an agent run or a CLI token never reads the team's status.
  app.get('/status-summary', async (c) => {
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    c.header('Cache-Control', 'private, no-store')
    const teamId = c.get('teamId')
    const viewerId = c.get('userId')
    const summary = await buildStatusSummary({ teamId, viewerId }, { now, readers: statusReaders })

    if (!(await stillMember(viewerId, teamId)))
      throw new AppError(403, 'forbidden', 'You are not a member of this team')

    return c.json(summary)
  })

  return app
}
