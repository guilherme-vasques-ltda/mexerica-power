// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { supportsPlanOffer } from '../engine/plan-offers'
import { planStatus } from '../plan-status-approval/live'
import { forgetConnectionPlacements } from '../projects/area'

import { announced, setAutoRule } from './auto-dispatch'
import { captainChat, isChatOp } from './captain-chat'
import { invalid, knownServices, laterProviders, operation } from './contract'
import { advance, startWorker } from './dispatch'
import { platformJobsDeps, startPlatformWork } from './platform/jobs'
import { createPlatformRoutes } from './platform/routes'
import { services } from './runtime'
import { grantOverview, projectOverview, projectThread } from './overview'
import { linkProject } from './project-link'
import { change, snapshot } from './service'

import type { Provider } from './adapter'
import type { Operation, Scope } from './contract'
import type { Services } from './service'
import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

export function requirePerson(auth: Pick<AuthVariables, 'sessionId' | 'agentRun' | 'cliToken'>) {
  if (!auth.sessionId || auth.cliToken || auth.agentRun)
    throw new AppError(403, 'session_required', 'Abra o aplicativo para gerenciar plugins.')
}

/** `known` names the services the app can show; the server's own callers know them all. */
export async function perform(
  deps: Services,
  scope: Scope,
  input: unknown,
  known: readonly Provider[] = laterProviders,
  supported = supportsPlanOffer,
) {
  const parsed = operation.safeParse(input)

  if (!parsed.success) throw invalid()
  const op: Operation = parsed.data
  const view = async (sessionId?: string) => {
    const current = await snapshot(deps, scope, sessionId, known)
    const bots = [...new Set(current.destinations.flatMap((d) => Object.keys(d.grants)))]
    const flags = await Promise.all(
      bots.map(async (id) => [id, await supported(scope, id)] as const),
    )

    return announced(
      current,
      flags.filter(([, enabled]) => enabled).map(([id]) => id),
    )
  }

  if (op.kind === 'list') return view(op.sessionId)
  if (op.kind === 'projectOverview' || op.kind === 'projectThread' || isChatOp(op)) throw invalid()
  if (op.kind === 'refresh') await advance(deps, scope, op.id)
  else if (op.kind === 'overview') await grantOverview(deps, scope, op.id, op.bots)
  else if (op.kind === 'linkProject') await linkProject(deps, scope, op.id, op.projectId)
  else if (op.kind === 'autoDispatch') {
    if (op.rule && !(await supported(scope, op.botId))) throw invalid()
    await setAutoRule(deps, scope, op)
  } else await change(deps, scope, op)
  // A connection gone takes its conversations out of the person's project groups (MEP-620).
  if (op.kind === 'disconnect') await forgetConnectionPlacements(scope, op.id)

  return view()
}

/** The person's own reads of a whole project; everything else answers with the snapshot. */
export async function respond(
  deps: Services,
  scope: Scope,
  input: unknown,
  known: readonly Provider[] = laterProviders,
) {
  const parsed = operation.safeParse(input)

  if (parsed.success && parsed.data.kind === 'projectOverview')
    return projectOverview(deps, scope, parsed.data.id)
  if (parsed.success && parsed.data.kind === 'projectThread')
    return projectThread(deps, scope, parsed.data.id, parsed.data.thread)
  // The side chat with a captain (MEP-625): only here, from the person's own session.
  if (parsed.success && isChatOp(parsed.data)) return captainChat(deps, scope, parsed.data)

  return perform(deps, scope, input, known)
}

const planOwner = (auth: AuthVariables, teamId: string) => ({
  ...auth,
  teamId: teamId.toLowerCase(),
})

export function createPluginRoutes(deps: Services = services) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.route(
    '/v1',
    createPlatformRoutes<AuthVariables>({
      guards: [requireAuth, requireTeamMember() as MiddlewareHandler],
      person: requirePerson,
    }),
  )
  // The owner's standing consents to read a plan's progress (MEP-775).
  app.get('/:teamId/plan-status/:botId', requireAuth, requireTeamMember(), async (c) => {
    c.header('Cache-Control', 'no-store')
    requirePerson(c.var)

    return c.json({
      rules: await planStatus.list(planOwner(c.var, c.req.param('teamId')), c.req.param('botId')),
    })
  })
  app.delete('/:teamId/plan-status/:botId/:id', requireAuth, requireTeamMember(), async (c) => {
    requirePerson(c.var)
    const revoked = await planStatus.revoke(
      planOwner(c.var, c.req.param('teamId')),
      c.req.param('botId'),
      c.req.param('id'),
    )

    return c.json({ revoked })
  })
  app.post('/:teamId', requireAuth, requireTeamMember(), async (c) => {
    c.header('Cache-Control', 'no-store')
    requirePerson(c.var)
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) throw invalid()
    const scope = { userId: c.get('userId'), teamId: c.req.param('teamId').toLowerCase() }

    const known = knownServices(c.req.query('services'))

    return c.json(await respond(deps, scope, await c.req.json().catch(() => null), known))
  })

  return app
}

export const startPluginWorker = () => {
  const stopDelegation = startWorker(services)
  const stopPlatform = startPlatformWork(platformJobsDeps())

  return () => {
    stopDelegation()
    stopPlatform()
  }
}
