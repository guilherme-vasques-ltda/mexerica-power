// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  cancelRuntimeLogin,
  requireLoginInstance,
  startRuntimeLogin,
  submitRuntimeLoginCode,
} from '@/lib/claude-code-preview/runtime-login'
import { publicLogin, readRuntimeLogin } from '@/lib/claude-code-preview/runtime-login-store'
import { requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import { assertLoginChoice, limitedLogin } from '@/mexerica/ios-model-limits/guard'
import { fromWeb, requireWebConfirmation } from '@/mexerica/web-ai-sign-in/gate'
import { connectedNotice } from '@/mexerica/web-ai-sign-in/notice'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono, MiddlewareHandler } from 'hono'

/** Whether this person manages the computer; a Box's owner is whoever holds it now. */
async function managesComputer(userId: string, teamId: string, deviceId: string): Promise<boolean> {
  try {
    await requireDeviceAccess(userId, teamId, deviceId, 'manage')

    return true
  } catch (error) {
    if (error instanceof AppError && error.status === 404) return false
    throw error
  }
}

/**
 * Signing a team's agent in is an administrator's job. Those who manage a computer sign in its
 * agents themselves, a Box's new owner included, though its runtime id still names the
 * transport user; those who only use it do not. The endpoint resolution checks access again.
 */
export function loginRole(
  manages: typeof managesComputer = managesComputer,
): MiddlewareHandler<{ Variables: TeamAuthVariables }> {
  return async (c, next) => {
    const ref = parseLocalRuntimeId(c.req.param('runtimeId') ?? '')

    if (ref && (await manages(c.get('userId'), c.get('teamId'), ref.deviceId))) await next()
    else await requireTeamRole('ADMINISTRATOR')(c, next)
  }
}

export const requireLoginRole = loginRole()

const routeDeps = {
  role: requireLoginRole,
  confirm: requireWebConfirmation,
  notice: connectedNotice,
  start: startRuntimeLogin,
  submit: submitRuntimeLoginCode,
}

export function registerRuntimeLoginRoutes(
  teamScoped: Hono<{ Variables: TeamAuthVariables }>,
  deps = routeDeps,
) {
  const path = '/agent-runtimes/:runtimeId/login'

  teamScoped.post(path, deps.role, async (c) => {
    c.header('Cache-Control', 'no-store')
    const teamId = c.get('teamId')
    const runtimeId = c.req.param('runtimeId')

    await deps.confirm(c, runtimeId)
    const notice = fromWeb(c) ? await deps.notice(teamId, runtimeId) : undefined

    return c.json(
      limitedLogin(c, await deps.start(teamId, runtimeId, c.get('userId'), notice)),
      202,
    )
  })
  teamScoped.get(path, deps.role, async (c) => {
    c.header('Cache-Control', 'no-store')
    await requireLoginInstance(c.get('teamId'), c.req.param('runtimeId'), c.get('userId'))

    return c.json(
      limitedLogin(
        c,
        publicLogin(
          await readRuntimeLogin(c.get('teamId'), c.req.param('runtimeId'), c.get('userId')),
        ),
      ),
    )
  })
  teamScoped.delete(
    path,
    deps.role,
    zv('json', z.object({ attemptId: z.guid() }).strict()),
    async (c) => {
      await cancelRuntimeLogin(
        c.get('teamId'),
        c.req.param('runtimeId'),
        c.get('userId'),
        c.req.valid('json').attemptId,
      )

      return c.body(null, 204)
    },
  )
  teamScoped.post(
    `${path}/code`,
    deps.role,
    zv(
      'json',
      z
        .object({
          attemptId: z.guid(),
          // A code, an address, a choice or a typed value; checked against the step.
          code: z
            .string()
            .trim()
            .min(1)
            .max(4096)
            .regex(/^[^\r\n]+$/u),
        })
        .strict(),
    ),
    async (c) => {
      c.header('Cache-Control', 'no-store')
      const { attemptId, code } = c.req.valid('json')

      await deps.confirm(c, c.req.param('runtimeId'))
      assertLoginChoice(c, code)

      return c.json(
        limitedLogin(
          c,
          await deps.submit(
            c.get('teamId'),
            c.req.param('runtimeId'),
            c.get('userId'),
            attemptId,
            code,
          ),
        ),
      )
    },
  )
}
