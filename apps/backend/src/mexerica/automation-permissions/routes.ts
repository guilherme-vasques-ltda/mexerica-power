// Automation permissions (MEP-1790), mounted by the apps' home at
// /teams/:teamId/mexerica-home/automation-permissions. Only the automation's owner, signed in to the
// app, sees, allows or takes back: a Bot, a run or a CLI token never does.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { zv } from '@/lib/validate'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { standingAutomation } from './automation'
import { MAX_PERMISSIONS, PERMISSION_KINDS, parseTarget } from './rule'
import { allowAction, listPermissions, removePermission } from './store'

import type { StandingAutomation } from './automation'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const id = z.string().regex(/^[a-f\d]{24}$/u)
const triggerParam = z.object({ triggerId: id })
const allowBody = z
  .object({ kind: z.enum(PERMISSION_KINDS), target: z.string().min(1).max(4096) })
  .strict()

type Env = { Variables: TeamAuthVariables }

async function owned(c: Context<Env>, triggerId: string) {
  const scope = { triggerId, teamId: c.get('teamId'), userId: c.get('userId') }
  const person = c.get('sessionId') && !c.get('cliToken') && !agentCallerOf(c as never).agentCaller
  const automation = person ? await standingAutomation(scope) : null

  if (!automation) throw new AppError(404, 'not_found', 'Automation not found')

  return { scope, automation }
}

async function present(
  scope: Parameters<typeof listPermissions>[0],
  automation: StandingAutomation,
) {
  return {
    state: automation.state,
    /** The Bot's computer, so the app offers to choose a folder only on that one. */
    runtimeId: automation.conversation.runtimeId ?? null,
    permissions: (await listPermissions(scope)).map((permission) => ({
      id: permission._id.toHexString(),
      kind: permission.kind,
      target: permission.target,
      approvedAt: permission.approvedAt.toISOString(),
      /** False once the instructions, the Bot or its computer changed: it counts again when allowed again. */
      current: permission.basis === automation.basis,
    })),
  }
}

export function createAutomationPermissionRoutes() {
  const app = new Hono<Env>()

  app.get('/:triggerId', zv('param', triggerParam), async (c) => {
    const { scope, automation } = await owned(c, c.req.valid('param').triggerId)

    return c.json(await present(scope, automation))
  })

  app.post('/:triggerId', zv('param', triggerParam), zv('json', allowBody), async (c) => {
    const { scope, automation } = await owned(c, c.req.valid('param').triggerId)
    const { kind, target: raw } = c.req.valid('json')
    const target = parseTarget(kind, raw)

    if (!target)
      throw new AppError(
        400,
        'invalid_permission_target',
        kind === 'open_site'
          ? 'Enter the address of one public site'
          : 'Enter the full path of one folder that is not hidden or protected',
      )
    if (automation.state !== 'ready' || !automation.basis)
      throw new AppError(409, 'permission_not_applied', 'This Bot does not use these permissions')
    if (!(await allowAction(scope, { kind, target }, automation.basis, new Date())))
      throw new AppError(
        409,
        'permission_limit',
        `An automation takes at most ${String(MAX_PERMISSIONS)} permissions`,
      )
    logEvent('info', 'mexerica.automation_permission.allowed', {
      trigger_id: scope.triggerId,
      kind,
    })

    return c.json(await present(scope, automation))
  })

  app.delete(
    '/:triggerId/:permissionId',
    zv('param', triggerParam.extend({ permissionId: id })),
    async (c) => {
      const { triggerId, permissionId } = c.req.valid('param')
      const { scope, automation } = await owned(c, triggerId)

      await removePermission(scope, permissionId)
      logEvent('info', 'mexerica.automation_permission.removed', { trigger_id: triggerId })

      return c.json(await present(scope, automation))
    },
  )

  return app
}
