// Installed skills the check no longer passes. /teams/:teamId/mexerica-skill-alerts lists them
// and takes the decision: an administrator's for a team skill, the person's own for a personal
// one. /mexerica-skill-alerts/notices is what the Desktop shows as a system notification.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getMyTeams } from '@/lib/identity/teams'
import { zv } from '@/lib/validate'

import {
  appSessionGate,
  isAppSession,
  isPersonal,
  requireRole,
  scopeOf,
} from '../skill-packs/scope-gates'
import { approvedScopePackages } from '../skill-validation/delivery'
import { refreshSkills } from '../skill-validation/refresh'

import { decideAlert, markAlertsSeen, scopeAlerts, unseenAlerts } from './store'

import type { SkillAlert } from './store'
import type { ScopeVariables } from '../skill-packs/scope-gates'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

const digest = z.string().regex(/^[0-9a-f]{64}$/u)
const decisionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  digest,
  decision: z.enum(['keep', 'stop']),
})
const seenSchema = z.object({
  notices: z
    .array(z.object({ id: z.string().min(1).max(300), digest }))
    .min(1)
    .max(100),
})

const view = ({ name, digest, reason, stopped, decision }: SkillAlert) => ({
  name,
  digest,
  reason,
  stopped,
  decision,
})

/** Checks the scope first, so the page is right even before an Agent uses the skills. */
async function checkScope(scope: string) {
  await approvedScopePackages(scope, await refreshSkills([scope]))
}

export function createSkillAlertRoutes(check: (scope: string) => Promise<void> = checkScope) {
  const app = new Hono<{ Variables: ScopeVariables }>()

  app.get('/', async (c) => {
    const scope = scopeOf(c)

    await check(scope)

    return c.json({
      canDecide: isAppSession(c) && (isPersonal(c) || c.get('teamRole') === 'ADMINISTRATOR'),
      alerts: (await scopeAlerts(scope)).map(view),
    })
  })
  app.post(
    '/decide',
    requireRole('ADMINISTRATOR'),
    appSessionGate('skills'),
    zv('json', decisionSchema),
    async (c) => {
      if (!(await decideAlert(scopeOf(c), c.req.valid('json'), c.get('userId'))))
        throw new AppError(409, 'skill_changed_since_review', 'This skill changed; review it again')

      return c.json({ ok: true })
    },
  )

  return app
}

async function unseen(userId: string) {
  const administered = (await getMyTeams(userId)).filter((team) => team.role === 'ADMINISTRATOR')

  return unseenAlerts(
    userId,
    administered.map((team) => team.id),
  )
}

/** `signedIn` is the server's sign-in check. */
export function createSkillAlertNoticeRoutes(
  signedIn: MiddlewareHandler<{ Variables: AuthVariables }>,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', signedIn)
  app.get('/notices', async (c) =>
    c.json({
      notices: (await unseen(c.get('userId'))).map((alert) => ({
        id: alert._id,
        teamId: alert.teamId,
        ...view(alert),
      })),
    }),
  )
  app.post('/notices/seen', zv('json', seenSchema), async (c) => {
    const visible = new Set((await unseen(c.get('userId'))).map((alert) => alert._id))
    const seen = c.req.valid('json').notices.filter(({ id }) => visible.has(id))

    if (seen.length > 0) await markAlertsSeen(c.get('userId'), seen)

    return c.body(null, 204)
  })

  return app
}
