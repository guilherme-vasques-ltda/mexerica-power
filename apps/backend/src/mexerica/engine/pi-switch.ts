// The server's switch for the Pi the app carries: nobody, the teams on a list, or everyone. The
// computer hears it with each ping of its tunnel; an app that hears nothing counts as nobody.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const everyone = () => config.mexericaEngineRemoval || config.mexericaPi === 'everyone'
const listed = () => (config.mexericaPi === 'teams' ? config.mexericaPiTeams : [])

/** Whether this team has Pi. */
export const piOn = (teamId?: string) => everyone() || listed().includes(teamId ?? '')

/** Whether a computer of this person gets it: in any of their teams. */
export async function piOnFor(userId: string): Promise<boolean> {
  if (everyone()) return true
  const ids = listed().filter((id) => ObjectId.isValid(id))

  if (!ids.length || !ObjectId.isValid(userId)) return false

  return Boolean(
    await teams().findOne(
      {
        _id: { $in: ids.map((id) => new ObjectId(id)) },
        deletedAt: { $exists: false },
        members: { $elemMatch: { userId: new ObjectId(userId), deletedAt: { $exists: false } } },
      },
      { projection: { _id: 1 } },
    ),
  )
}

/** Whether this agent is the Pi the app carries, not one the person installed. */
export const carriedPi = (
  status: Pick<LocalRuntimeStatus, 'agents' | 'instances'> | undefined,
  { provider, instanceId }: { provider: string; instanceId?: string },
) =>
  provider === 'pi' &&
  (instanceId ? status?.instances?.find((row) => row.instanceId === instanceId) : status?.agents.pi)
    ?.cli.bundled === true

/**
 * Whether this conversation is on the Pi the app carries in a team that no longer has it: no turn
 * starts there, and its messages wait in the queue until somebody who may move it chooses another
 * model. With the computer away, its last report says which Pi it runs.
 */
export async function heldOnPi(
  conversation: Pick<AgentConversation, 'teamId' | 'runtimeId'> | null | undefined,
): Promise<boolean> {
  const agent = parseLocalRuntimeId(conversation?.runtimeId ?? '')

  if (agent?.provider !== 'pi' || piOn(conversation?.teamId)) return false
  const { userId, deviceId } = agent
  const status = (await runtimePresenceStore().get(userId, deviceId))?.status

  if (status) return carriedPi(status, agent)

  return (await getAgentDevice(userId, deviceId))?.carriedPi === true
}

export const piHeldConversation = async (sessionId: string) =>
  heldOnPi(
    await agentConversations().findOne(
      { sessionId },
      { projection: { _id: 0, teamId: 1, runtimeId: 1 } },
    ),
  )

/** The last word before a prompt leaves, for what never waited in the queue (a chat channel's post). */
export async function assertPiOn(teamId: string, runtimeId: string | undefined): Promise<void> {
  if (await heldOnPi({ teamId, runtimeId }))
    throw new AppError(
      409,
      'model_unavailable',
      'This model is not available right now. Choose another one to continue.',
    )
}

/** What a team without Pi may start an Agent on unasked; a Pi the person installed is theirs. */
export const startsUnasked = (teamId: string) => {
  const on = piOn(teamId)

  return ({ provider, local }: Pick<RuntimeInstance, 'provider' | 'local'>) =>
    on || provider !== 'pi' || !(local?.modelOff || local?.mexericaAi)
}
