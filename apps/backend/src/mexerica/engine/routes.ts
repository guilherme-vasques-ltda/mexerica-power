import { z } from 'zod'

import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { engineDefaultModel, requireEmbedded, requireEngineEnabled, unavailable } from './choice'
import { piMoveOffer } from './pi-offer'
import { ENGINE } from './report'
import { switchEngine } from './switch'

import type { TeamDefaultModel } from '../default-model/store'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type AppContext = Context<{ Variables: AuthVariables }>

function appUser(c: AppContext) {
  requireEngineEnabled()
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'forbidden', 'Choose the engine from the app.')

  return c.get('userId')
}

const address = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u)
const choice = z
  .object({
    teamId: z.string().min(1).max(64),
    fromRuntimeId: address,
    runtimeId: address,
    recover: z.literal(true).optional(),
    /** The engine's model the owner chose, for an Agent leaving a Pi its team no longer has. */
    model: z.string().min(1).max(200).optional(),
  })
  .strict()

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

/** Whether the Agent's owner can move it to Pi, or back, for the app that offers it. */
export async function botEngineMove(c: AppContext) {
  const userId = appUser(c)
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Team membership is required.')

  return c.json({
    move: await piMoveOffer({ teamId, userId, sessionId: c.req.param('sessionId') ?? '' }),
  })
}

export async function newBotPlacement(
  c: AppContext,
  teamId: string,
  agentRuntime?: OpenAbProvider,
  runtimeId?: string,
  runtimeLabel?: string,
  preset?: TeamDefaultModel | null,
) {
  const ref = parseLocalRuntimeId(runtimeId ?? '')

  if (agentRuntime !== ENGINE && ref?.provider !== ENGINE)
    return { agentRuntime, runtimeId, runtimeLabel }
  const userId = appUser(c)

  if (!runtimeId || ref?.provider !== ENGINE || (agentRuntime && agentRuntime !== ENGINE))
    throw unavailable()
  const target = await requireRuntimeInstance(teamId, runtimeId, userId)

  const engine = requireEmbedded(target, userId)
  const model =
    preset?.runtimeId === target.id && engine.models?.includes(preset.model)
      ? preset.model
      : engineDefaultModel(engine)

  if (engine.models && !model) throw unavailable()

  return {
    agentRuntime: target.provider,
    runtimeId: target.id,
    runtimeLabel: target.label,
    ...(engine.models && model && { initialModel: model }),
  }
}
