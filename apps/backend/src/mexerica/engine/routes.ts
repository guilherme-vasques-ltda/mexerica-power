import { z } from 'zod'

import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { requireEmbedded, requireEngineEnabled, unavailable } from './choice'
import { ENGINE } from './report'
import { switchEngine } from './switch'
import { saveWorkspace, signedInApp } from './workspace-authorization'

import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type AppContext = Context<{ Variables: AuthVariables }>

function appUser(c: AppContext) {
  requireEngineEnabled()
  if (!signedInApp(c.var)) throw new AppError(403, 'forbidden', 'Choose the engine from the app.')

  return c.get('userId')
}

const address = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u)
const choice = z
  .object({
    teamId: z.string().min(1).max(64),
    fromRuntimeId: address,
    runtimeId: address,
    recover: z.literal(true).optional(),
  })
  .strict()

const workspace = z
  .object({
    teamId: z.string().min(1).max(64),
    runtimeId: address,
    folder: z.string().uuid().toLowerCase().nullable(),
    version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  })
  .strict()

export async function changeEngineWorkspace(c: AppContext) {
  if (!config.agent.engineWorkspaceTest)
    throw new AppError(404, 'not_found', 'Workspace selection is not available.')
  const userId = appUser(c)
  const body = workspace.safeParse(await c.req.json().catch(() => null))

  if (
    !body.success ||
    (body.data.version === 5 && body.data.folder !== null && !config.agent.engineScreenTest) ||
    (body.data.version === 4 && body.data.folder !== null && !config.agent.engineResourcesTest) ||
    (body.data.version === 3 && body.data.folder !== null && !config.agent.engineTerminalTest)
  )
    throw new AppError(400, 'invalid_request', 'Invalid workspace selection.')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Team membership is required.')
  const { runtimeId, folder, version } = body.data
  const sessionId = c.req.param('sessionId') ?? ''

  return c.json(await saveWorkspace({ teamId, sessionId, userId, runtimeId }, { folder, version }))
}

export async function changeBotEngine(c: AppContext) {
  const userId = appUser(c)
  const body = choice.safeParse(await c.req.json().catch(() => null))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid engine choice.')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Team membership is required.')

  return c.json(
    await switchEngine({ ...body.data, teamId, userId, sessionId: c.req.param('sessionId') ?? '' }),
  )
}

export async function newBotPlacement(
  c: AppContext,
  teamId: string,
  agentRuntime?: OpenAbProvider,
  runtimeId?: string,
  runtimeLabel?: string,
) {
  const ref = parseLocalRuntimeId(runtimeId ?? '')

  if (agentRuntime !== ENGINE && ref?.provider !== ENGINE)
    return { agentRuntime, runtimeId, runtimeLabel }
  const userId = appUser(c)

  if (!runtimeId || ref?.provider !== ENGINE || (agentRuntime && agentRuntime !== ENGINE))
    throw unavailable()
  const target = await requireRuntimeInstance(teamId, runtimeId, userId)

  requireEmbedded(target, userId)

  return { agentRuntime: target.provider, runtimeId: target.id, runtimeLabel: target.label }
}
