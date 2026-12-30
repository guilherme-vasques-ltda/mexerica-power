import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import * as delegationGuide from '../delegation-guide/routes'
import { createActionHistoryRoutes, historyCapabilities } from './action-history'
import { listBergaAttention } from './attention'
import { answerAutonomy, hasSuggestion, listAutonomy } from './autonomy-actions'
import { dismissAutopilot, listAutopilotHistory, sendAutopilotReply } from './autopilot'
import { MAX_REPLY_CHARS } from './autopilot-deliver-safety'
import { checkNow, showNotices } from './autopilot-guards'
import { listScheduleEvents } from './autopilot-schedule-events'
import { answerAutopilotReview, autopilotReviewAnswer } from './autopilot-review'
import { answerAutopilotRule, listAutopilotRules, suggestAutopilotRules } from './autopilot-rules'
import {
  normalizeAutopilotScope,
  readAutopilotSettings,
  updateAutopilotSettings,
} from './autopilot-settings'
import { bergaBrief, briefView, updateBergaBrief } from './brief'
import { createDirectorRoutes, directorCapabilities } from './director-routes'
import {
  deliverBergaReport,
  dispatchBerga,
  recoverBergaDispatch,
  listBergaRequests,
  listBergaOpenWork,
  listBergaOverviewRequests,
  stopBerga,
} from './dispatch'
import { pauseBerga, resumePausedBerga, towerRequests } from './dispatch-pause'
import { bergaFullAccess } from './full-access'
import { registerBergaOpenWork } from './history'
import { bindBerga } from './hooks'
import { missedRequestRoutes } from './missed-requests/routes'
import { openBerga } from './identity'
import {
  proposeBerga,
  proposeBergaLoopControl,
  answerBergaProposal,
  listTowerProposals,
} from './proposals'
import { createStepAdjustmentRoutes } from './step-adjustment-routes'
import { catalogBerga, readBergaRoutePolicy, updateBergaRoutePolicy } from './routing'
import { appTowerPage, towerCursor, towerPage } from './tower'

import type { AutopilotDeps } from './autopilot'
import type { DeliverDeps } from './autopilot-deliver'
import type { AutopilotRulesDeps } from './autopilot-rules'
import type { AutopilotSettingsView } from './autopilot-settings'
import type { Scope } from './proposal-store'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) =>
  normalizeAutopilotScope({ userId: c.get('userId'), teamId: c.get('teamId') })
const locale = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
  .optional()
const chat = z.object({ locale }).strict()
const autopilotSendBody = z
  .object({ reply: z.string().max(MAX_REPLY_CHARS).optional(), locale })
  .strict()
const page = z.object({ cursor: towerCursor.optional() }).strict()
const ruleAnswer = z
  .object({
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    decision: z.enum(['enable', 'dismiss', 'revoke']),
  })
  .strict()
const answer = z.object({ accept: z.union([z.boolean(), z.literal('draft')]) }).strict()
const record = z.record(z.string(), z.unknown())
const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const resource = zv('param', z.object({ id }))
const autopilotProposal = zv('param', z.object({ id: z.string().regex(/^[a-f0-9]{64}$/iu) }))
const bot = zv('param', z.object({ botId: id }))

export function registerBerga() {
  bindBerga({
    bergaBrief,
    towerPage,
    catalogBerga,
    dispatchBerga,
    listBergaOverviewRequests,
    stopBerga,
    recoverBergaDispatch,
    deliverBergaReport,
    proposeBerga,
    proposeBergaLoopControl,
    delegationGuide: delegationGuide.delegationGuideForBerga,
  })
  registerBergaOpenWork(listBergaOpenWork)
}

export function createBergaRoutes(options?: {
  requestPause?: boolean | 'resume-only'
  autopilot?: Partial<AutopilotDeps>
  autopilotDeliver?: Partial<DeliverDeps>
  autopilotRules?: Partial<AutopilotRulesDeps>
  autopilotSettings?: {
    read?: (scope: Scope) => Promise<AutopilotSettingsView>
    update?: (scope: Scope, patch: unknown) => Promise<AutopilotSettingsView>
  }
}) {
  registerBerga()
  const app = new Hono<Env>()
  const canPause = options?.requestPause === true
  const canResume = canPause || options?.requestPause === 'resume-only'
  const pauseCapability = canResume ? { requestPause: 1 } : {}

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId')
    ) {
      throw new AppError(403, 'berga_sign_in_required', 'Sign in to open Berga.')
    }
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 32_768 }))
  app.get('/capabilities', (c) =>
    c.json({
      berga: 1,
      missedRequests: 1,
      ...(config.mexericaBergaRequiredReviewer ? { requiredReviewer: 1 } : {}),
      ...pauseCapability,
      autopilot: 1,
      autopilotAssisted: 1,
      autopilotSchedule: 1,
      ...(config.mexericaBergaAutopilot.autonomousEnabled ? { autopilotAuto: 1 } : {}),
      autopilotRules: 1,
      ...historyCapabilities,
      ...(bergaFullAccess() ? { botSections: 1 } : {}),
      ...directorCapabilities(),
      ...delegationGuide.delegationGuideCapabilities(),
    }),
  )
  app.route('/missed-requests', missedRequestRoutes()).route('/', createDirectorRoutes())
  app.route('/', createStepAdjustmentRoutes())
  app.route('/', createActionHistoryRoutes())
  app.route('/delegation-guide', delegationGuide.createDelegationGuideRoutes())
  app.post('/chat', zv('json', chat), async (c) =>
    c.json(await openBerga(scope(c), c.req.valid('json').locale ?? 'en')),
  )
  app.get('/tower', zv('query', page), async (c) => {
    const owner = scope(c)
    const [work, requests, bots, proposalLists, autonomy] = await Promise.all([
      appTowerPage(owner, c.req.valid('query').cursor),
      listBergaRequests(owner),
      catalogBerga(owner),
      listTowerProposals(owner),
      listAutonomy(owner),
    ])

    return c.json({
      ...work,
      ...pauseCapability,
      requests: await towerRequests(owner, requests, canResume, canPause),
      bots,
      ...proposalLists,
      autonomy,
      asOf: new Date().toISOString(),
    })
  })
  const revision = zv(
    'json',
    z
      .object({ expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) })
      .strict(),
  )

  for (const action of ['pause', 'resume'] as const) {
    app.post(
      `/requests/:id/${action}`,
      async (c, next) => {
        if (action === 'pause' ? !canPause : !canResume) return c.notFound()
        await next()
      },
      resource,
      revision,
      async (c) => {
        const change = action === 'pause' ? pauseBerga : resumePausedBerga

        return c.json(
          await change(scope(c), c.req.valid('param').id, c.req.valid('json').expectedRevision),
        )
      },
    )
  }
  app.get('/attention', async (c) =>
    c.json({ items: await listBergaAttention(scope(c), c.get('teamRole')) }),
  )
  app.post('/requests/:id/stop', resource, zv('json', z.object({}).strict()), async (c) =>
    c.json(await stopBerga(scope(c), c.req.valid('param').id)),
  )
  app.post('/proposals/:id/answer', resource, zv('json', answer), async (c) =>
    c.json(
      await answerBergaProposal(scope(c), c.req.valid('param').id, c.req.valid('json').accept),
    ),
  )
  app.post('/autonomy/:id/answer', resource, zv('json', ruleAnswer), async (c) =>
    c.json(await answerAutonomy(scope(c), c.req.valid('param').id, c.req.valid('json'))),
  )
  app.get('/autopilot/proposals', async (c) =>
    c.json({ proposals: await showNotices(scope(c), options?.autopilot) }),
  )
  app.post('/autopilot/diagnose', zv('json', chat), async (c) =>
    c.json(await checkNow(scope(c), c.req.valid('json').locale, options?.autopilot)),
  )
  app.post(
    '/autopilot/proposals/:id/dismiss',
    autopilotProposal,
    zv('json', z.object({}).strict()),
    async (c) => c.json(await dismissAutopilot(scope(c), c.req.valid('param').id)),
  )
  app.post(
    '/autopilot/proposals/:id/send',
    autopilotProposal,
    zv('json', autopilotSendBody),
    async (c) =>
      c.json(
        await sendAutopilotReply(
          scope(c),
          c.req.valid('param').id,
          c.req.valid('json'),
          options?.autopilotDeliver,
        ),
      ),
  )
  app.get('/autopilot/audit', async (c) => {
    const [entries, events] = await Promise.all([
      listAutopilotHistory(scope(c)),
      listScheduleEvents(scope(c)),
    ])

    return c.json({ entries, events })
  })
  app.get('/autopilot/settings', async (c) =>
    c.json(await (options?.autopilotSettings?.read ?? readAutopilotSettings)(scope(c))),
  )
  app.put('/autopilot/settings', zv('json', record), async (c) =>
    c.json(
      await (options?.autopilotSettings?.update ?? updateAutopilotSettings)(
        scope(c),
        c.req.valid('json'),
      ),
    ),
  )
  app.post('/autopilot/review', zv('json', autopilotReviewAnswer), async (c) =>
    c.json(await answerAutopilotReview(scope(c), c.req.valid('json'))),
  )
  app.get('/autopilot/rules', async (c) =>
    c.json(await listAutopilotRules(scope(c), options?.autopilotRules)),
  )
  app.post('/autopilot/rules/suggest', zv('json', chat), async (c) =>
    c.json(
      await suggestAutopilotRules(
        scope(c),
        c.req.valid('json').locale ?? 'en',
        options?.autopilotRules,
      ),
    ),
  )
  app.post('/autopilot/rules/:id/answer', autopilotProposal, zv('json', ruleAnswer), async (c) =>
    c.json(
      await answerAutopilotRule(
        scope(c),
        c.req.valid('param').id,
        c.req.valid('json'),
        options?.autopilotRules,
      ),
    ),
  )
  app.get('/brief', async (c) => {
    const member = scope(c)
    const brief = await bergaBrief(member, briefView(c.req.query()))
    const autonomySuggested =
      !brief.quiet && !brief.preferences.focus && (await hasSuggestion(member).catch(() => false))

    return c.json({ ...brief, autonomySuggested })
  })
  app.put('/brief', zv('json', record), async (c) =>
    c.json(await updateBergaBrief(scope(c), c.req.valid('json'), briefView(c.req.query()))),
  )
  app.get('/bots/:botId/route', bot, async (c) =>
    c.json(await readBergaRoutePolicy(scope(c), c.req.valid('param').botId)),
  )
  app.put('/bots/:botId/route', bot, zv('json', record), async (c) =>
    c.json(await updateBergaRoutePolicy(scope(c), c.req.valid('param').botId, c.req.valid('json'))),
  )

  return app
}
