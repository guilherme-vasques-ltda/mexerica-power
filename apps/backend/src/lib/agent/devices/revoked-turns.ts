// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Ends the turns running on a computer when the person who sent them may no longer use it.
import { setTimeout } from 'node:timers/promises'

import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { cancelRuntimeTurn } from '@/lib/claude-code-preview/turn-cancel'
import { mapPool } from '@/lib/concurrency'
import { getMyTeams, getTeamMembers } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { canOpenDevice, deviceOwner, revokeBoxStreams } from './box-access'
import { localRuntimeUrl, parseLocalRuntimeUrl } from './local-runtime/address'
import {
  getAgentDevice,
  isActiveTeamMember,
  listDevicesGrantedInTeam,
  listTeamBoxes,
} from './store'

import type { AgentDevice } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter } from 'mongodb'

type Turns = Filter<AgentConversation>
type Computer = Pick<AgentDevice, 'userId' | 'deviceId'>

const ACTIVE_TURN = 'claudeCodePreviewContext.activeTurnKey'
const SENDER = 'claudeCodePreviewContext.activeTurnUserId'
const NOT_TOLD: Turns = { 'claudeCodePreviewContext.revokedStopAt': { $exists: false } }
/** A computer never holds up the deletion of its team or its own removal for longer than this. */
const STOP_MS = 10_000
/** A computer that was away longer than this has nothing of an old turn left to end. */
const AWAY_MS = 7 * 24 * 60 * 60 * 1_000

const failed = (fields: Record<string, string>) => (error: unknown) => {
  logError('agent.revoked_turns.failed', error, fields, 'warn')
}

/** What these people sent to this computer in this team; with no sender noted, the owner did. */
const sentBy = (actorIds: string[], { userId, deviceId }: Computer, teamId: string): Turns => ({
  $and: [
    { teamId },
    onDevice(userId, deviceId),
    {
      $or: [
        { [SENDER]: { $in: actorIds } },
        { [SENDER]: { $exists: false }, userId: { $in: actorIds } },
      ],
    },
  ],
})

/**
 * Closes what people who lost these computers have open on them, and ends the turns they sent.
 * Their access must be gone already. The turns are marked before the streams close, so one that is
 * still being set up, or whose stream this closes, ends as stopped. The cancels go out after, also
 * when a computer did not confirm the closing; nobody waits for them unless `wait` says so.
 */
export async function revokeComputerUse(
  devices: AgentDevice[],
  actorIds: string[],
  teamId: string,
  {
    closeStreams = () => revokeBoxStreams(devices, actorIds, teamId),
    wait = false,
  }: { closeStreams?: () => Promise<void>; wait?: boolean } = {},
): Promise<void> {
  const note = failed({ team_id: teamId })
  const turns = await lostTurns(devices, actorIds, teamId).catch((error: unknown) => {
    note(error)

    return []
  })

  await Promise.all(turns.map(markRevoked)).catch(note)
  try {
    await closeStreams()
  } finally {
    const cancels = mapPool(turns, 4, cancelTurns).then(() => undefined, note)

    if (wait) await bounded(cancels)
  }
}

async function lostTurns(
  devices: AgentDevice[],
  actorIds: string[],
  teamId: string,
): Promise<Turns[]> {
  if (!devices.length || !actorIds.length) return []
  const members = new Set((await getTeamMembers(teamId)).map((member) => member.id))

  return devices.flatMap((device) => {
    // An owner keeps their own computer, unless they are the one who left.
    const lost = actorIds.filter((id) => id !== deviceOwner(device) || !members.has(id))

    return lost.length ? [sentBy(lost, device, teamId)] : []
  })
}

/**
 * Ends every turn of a team about to be deleted, on anyone's computer, then closes the members'
 * streams to its computers. It runs first: once the team is gone, its computers accept no one.
 */
export async function stopTeamTurns(teamId: string): Promise<void> {
  const note = failed({ team_id: teamId })

  try {
    const [members, boxes, granted] = await Promise.all([
      getTeamMembers(teamId),
      listTeamBoxes(teamId),
      listDevicesGrantedInTeam(teamId),
    ])

    await untilQuiet({ teamId }).catch(note)
    await revokeBoxStreams(
      [...boxes, ...granted],
      members.map((member) => member.id),
      teamId,
    )
  } catch (error) {
    note(error)
  }
}

/** Ends every turn on a computer its owner is removing. It runs first, for the same reason. */
export async function stopDeviceTurns(userId: string, deviceId: string): Promise<void> {
  await untilQuiet(onDevice(userId, deviceId)).catch(failed({ device_id: deviceId }))
}

/** Cancels, then once more for what began while the first cancels were on their way. */
async function untilQuiet(turns: Turns): Promise<void> {
  const stop = async () => {
    for (const pass of [turns, { $and: [turns, NOT_TOLD] }]) {
      await markRevoked(pass)
      await cancelTurns(pass)
    }
  }

  await bounded(stop())
}

const bounded = (work: Promise<void>): Promise<void> =>
  Promise.race([work, setTimeout(STOP_MS, undefined, { ref: false })])

/**
 * A computer that was off missed the cancel, so it is told when it connects: about the recent
 * turns on it of everyone who may no longer use it, or whose team is gone.
 */
export async function stopRevokedTurns(userId: string, deviceId: string): Promise<void> {
  const held = await agentConversations()
    .aggregate<{ _id: { teamId: string; actorId: string } }>([
      {
        $match: {
          $and: [
            onDevice(userId, deviceId),
            NOT_TOLD,
            {
              teamId: { $exists: true },
              lastActiveAt: { $gte: new Date(Date.now() - AWAY_MS) },
              'claudeCodePreview.openabSessionId': { $exists: true },
            },
          ],
        },
      },
      { $group: { _id: { teamId: '$teamId', actorId: { $ifNull: [`$${SENDER}`, '$userId'] } } } },
    ])
    .toArray()

  await mapPool(held, 4, async ({ _id: { teamId, actorId } }) => {
    // The rule the computer itself opens by.
    const kept =
      (await isActiveTeamMember(actorId, teamId)) &&
      (await canOpenDevice(userId, deviceId, actorId, teamId))

    if (kept) return
    const turns = { $and: [sentBy([actorId], { userId, deviceId }, teamId), NOT_TOLD] }

    await markRevoked(turns)
    await cancelTurns(turns)
  })
}

/** Names the turn running in each of these conversations as one whose sender lost the computer. */
async function markRevoked(turns: Turns): Promise<void> {
  await agentConversations().updateMany({ $and: [turns, { [ACTIVE_TURN]: { $exists: true } }] }, [
    { $set: { 'claudeCodePreviewContext.revokedTurnKey': `$${ACTIVE_TURN}` } },
  ])
}

/** Tells the computer of each of these conversations to stop its turn, running turns first. */
async function cancelTurns(turns: Turns): Promise<void> {
  const listed = await agentConversations()
    .find({ $and: [turns, { 'claudeCodePreview.openabSessionId': { $exists: true } }] })
    .sort({ [ACTIVE_TURN]: -1 })
    .project<Pick<AgentConversation, 'sessionId'>>({ sessionId: 1 })
    .toArray()

  await mapPool(listed, 8, async ({ sessionId }) => {
    try {
      await cancelTurn({ $and: [{ sessionId }, turns] })
    } catch (error) {
      failed({ session_id: sessionId })(error)
    }
  })
}

async function cancelTurn(current: Turns): Promise<void> {
  // Read again: someone who may still use the computer may have sent a turn since the list.
  const conversation = await agentConversations().findOne(current)
  const attachment = liveAttachment(conversation)
  const ref = attachment && parseLocalRuntimeUrl(attachment.runtimeUrl)

  if (!conversation?.teamId || !ref) return
  // Only at the computer the conversation is filed under, not at an address left from another.
  const filed = `local_${ref.userId}_${ref.deviceId}`

  if (conversation.runtimeId !== filed && !conversation.runtimeId?.startsWith(`${filed}_`)) return
  const from = await admitted(ref, conversation.teamId)

  if (!from) throw new Error('No one may reach this computer to stop the turn')
  await cancelRuntimeTurn(
    { url: localRuntimeUrl(ref, from.teamId, from.actorId), authKey: 'control' },
    conversation,
    attachment.openabSessionId,
    true,
  )
  const turnKey = conversation.claudeCodePreviewContext?.activeTurnKey ?? null

  // Not on a newer turn; the cancelled one may have cleared its key by now. The next turn replaces
  // the whole context, and this with it.
  await agentConversations().updateOne(
    { $and: [current, { [ACTIVE_TURN]: { $in: [turnKey, null] } }] },
    { $set: { 'claudeCodePreviewContext.revokedStopAt': new Date() } },
  )
}

/**
 * Someone the computer lets in: its owner, through this team or another they are in, or else a
 * teammate who may still use it.
 */
async function admitted(
  { userId, deviceId }: Computer,
  teamId: string,
): Promise<{ actorId: string; teamId: string } | null> {
  const device = await getAgentDevice(userId, deviceId)

  if (!device) return null
  const actorId = deviceOwner(device)

  if (await isActiveTeamMember(actorId, teamId)) return { actorId, teamId }
  const other = (await getMyTeams(actorId))[0]?.id

  if (other && !device.box) return { actorId, teamId: other }
  for (const { id } of await getTeamMembers(teamId))
    if (await canOpenDevice(userId, deviceId, id, teamId)) return { actorId: id, teamId }

  return null
}
