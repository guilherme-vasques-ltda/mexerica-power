// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { invalid, operation } from './contract'
import { advance, startWorker } from './dispatch'
import { services } from './runtime'
import { change, snapshot } from './service'

import type { Operation, Scope } from './contract'
import type { Services } from './service'
import type { AuthVariables } from '@/middleware/auth'

export function requirePerson(auth: Pick<AuthVariables, 'sessionId' | 'agentRun' | 'cliToken'>) {
  if (!auth.sessionId || auth.cliToken || auth.agentRun)
    throw new AppError(403, 'session_required', 'Abra o aplicativo para gerenciar plugins.')
}

export async function perform(deps: Services, scope: Scope, input: unknown) {
  const parsed = operation.safeParse(input)

  if (!parsed.success) throw invalid()
  const op: Operation = parsed.data

  if (op.kind === 'list') return snapshot(deps, scope, op.sessionId)
  if (op.kind === 'refresh') await advance(deps, scope, op.id)
  else await change(deps, scope, op)

  return snapshot(deps, scope)
}

export function createPluginRoutes(deps: Services = services) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.post('/:teamId', requireAuth, requireTeamMember(), async (c) => {
    c.header('Cache-Control', 'no-store')
    requirePerson(c.var)
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) throw invalid()
    const scope = { userId: c.get('userId'), teamId: c.req.param('teamId').toLowerCase() }

    return c.json(await perform(deps, scope, await c.req.json().catch(() => null)))
  })

  return app
}

export const startPluginWorker = () => startWorker(services)
