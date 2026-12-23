// Automation permissions (MEP-1790), mounted by the apps' home at
// /teams/:teamId/mexerica-home/automation-permissions. Only the automation's owner, signed in to the
// app, sees, allows or takes back: a Bot, a run or a CLI token never does.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { logError, logEvent } from '@/lib/observability'
import { zv } from '@/lib/validate'
import { agentCallerOf } from '@/mexerica/trigger-guard'
import { claimRunNow, parseRunRequestId, releaseRunNow } from '@/mexerica/trigger-run-now'

import { standingAutomation } from './automation'
import { presentLeftOut } from './left-out'
import { MAX_PERMISSIONS, PERMISSION_KINDS, parseTarget } from './rule'
import { allowAction, listPermissions, removePermission } from './store'

import type { StandingAutomation } from './automation'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const id = z.string().regex(/^[a-f\d]{24}$/u)
const triggerParam = z.object({ triggerId: id })
const rehearseBody = z.object({ requestId: z.string() }).strict()
const allowBody = z
  .object({
    kind: z.enum(PERMISSION_KINDS),
    target: z.string().min(1).max(4096),
    /** From a rehearsal's card: what was rehearsed, so nothing changed since is allowed by it. */
    basis: z.string().max(64).optional(),
  })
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
  const permissions = await listPermissions(scope)

  return {
    state: automation.state,
    /** This server can run it with its owner answering (`/rehearse`). */
    rehearsal: true,
    /** The Bot's computer, so the app offers to choose a folder only on that one. */
    runtimeId: automation.conversation.runtimeId ?? null,
    permissions: permissions.map((permission) => ({
      id: permission._id.toHexString(),
      kind: permission.kind,
      target: permission.target,
      approvedAt: permission.approvedAt.toISOString(),
      /** False once the instructions, the Bot or its computer changed: it counts again when allowed again. */
      current: permission.basis === automation.basis,
    })),
    /** The latest runs that left a step out. */
    leftOut: await presentLeftOut(
      scope,
      permissions.filter(({ basis }) => basis === automation.basis),
    ),
  }
}

export function createAutomationPermissionRoutes(fire: typeof fireTrigger = fireTrigger) {
  const app = new Hono<Env>()

  app.get('/:triggerId', zv('param', triggerParam), async (c) => {
    const { scope, automation } = await owned(c, c.req.valid('param').triggerId)

    return c.json(await present(scope, automation))
  })

  app.post('/:triggerId', zv('param', triggerParam), zv('json', allowBody), async (c) => {
    const { scope, automation } = await owned(c, c.req.valid('param').triggerId)
    const { kind, target: raw, basis } = c.req.valid('json')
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
    if (basis !== undefined && basis !== automation.basis)
      throw new AppError(412, 'automation_changed', 'This automation changed since the rehearsal')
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

  // The first run its owner watches: it does the work for real, and asks instead of skipping.
  app.post(
    '/:triggerId/rehearse',
    zv('param', triggerParam),
    zv('json', rehearseBody),
    async (c) => {
      const { scope, automation } = await owned(c, c.req.valid('param').triggerId)
      const { trigger } = automation
      const requestId = parseRunRequestId(c.req.valid('json').requestId)!
      const failed = (error: unknown) => {
        logError('mexerica.automation_rehearsal.failed', error, { trigger_id: scope.triggerId })
      }

      if (automation.state !== 'ready' || !automation.basis)
        throw new AppError(409, 'permission_not_applied', 'This Bot does not use these permissions')
      if (await claimRunNow(trigger._id, requestId))
        try {
          const { run } = await fire(trigger, undefined, {
            runKind: 'manual',
            fireId: requestId,
            rehearsal: automation.basis,
          })

          void run.catch(failed)
        } catch (error) {
          await releaseRunNow(trigger._id, requestId).catch(failed)
          throw error
        }

      return c.json({ sessionId: automation.conversation.sessionId })
    },
  )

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
