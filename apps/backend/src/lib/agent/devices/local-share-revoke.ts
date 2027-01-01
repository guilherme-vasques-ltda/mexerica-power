// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getTeamMembers, getTeamsByIds } from '@/lib/identity'
import { logEvent } from '@/lib/observability'

import { endSignInsOnLeave } from './agent-sign-ins'
import { dropFromTeamGrants, transferTeamComputers } from './device-grants'
import { dropOwnerTeamGrants } from './owner-grants'
import { dropDeviceShareTrusts, dropMemberShareTrusts } from './local-share-trust'
import { revokeComputerUse } from './revoked-turns'
import { listDevicesGrantedInTeam, listTeamBoxes } from './store'

import type { DeviceAccessChanger } from './access-audit'
import type { AgentDevice } from './store'

export type MemberRevocationDeps = {
  revokeTeamBoxStreams: (teamId: string, actorId: string) => Promise<void>
  listGranted: (teamId: string) => Promise<AgentDevice[]>
  revokeStreams: typeof revokeComputerUse
  dropFromGrants: typeof dropFromTeamGrants
  dropOwnerGrants: typeof dropOwnerTeamGrants
  transferComputers: typeof transferTeamComputers
  endSignIns: typeof endSignInsOnLeave
  teamOwner: (teamId: string) => Promise<string | null>
  dropTrusts: typeof dropMemberShareTrusts
  memberIds: (teamId: string) => Promise<string[]>
}
const memberRevocationDeps: MemberRevocationDeps = {
  // Every Box of that team.
  revokeTeamBoxStreams: async (teamId, actorId) =>
    revokeComputerUse(await listTeamBoxes(teamId).catch(() => []), [actorId], teamId),
  listGranted: (teamId) => listDevicesGrantedInTeam(teamId),
  revokeStreams: revokeComputerUse,
  dropFromGrants: dropFromTeamGrants,
  dropOwnerGrants: dropOwnerTeamGrants,
  transferComputers: transferTeamComputers,
  endSignIns: endSignInsOnLeave,
  teamOwner: async (teamId) => (await getTeamsByIds([teamId]))[0]?.ownerID ?? null,
  dropTrusts: dropMemberShareTrusts,
  memberIds: async (teamId) => (await getTeamMembers(teamId)).map((member) => member.id),
}

/**
 * For a person who left the team or was removed: closes what they have open on
 * its cloud computers and on members' computers granted in it, and drops them from
 * every grant there. Their own computers stop being granted there, closing every
 * teammate's stream on them; the team's cloud computers they owned pass to the
 * team's owner. Their trusts go so nothing carries over if they rejoin.
 * `by` is whoever removed them, or they themselves when they left.
 */
const noteUnconfirmed = (teamId: string, actorId: string) => (error: unknown) => {
  logEvent('warn', 'agent.device.member_revoke_streams_unconfirmed', {
    team_id: teamId,
    user_id: actorId,
    error: String(error),
  })
}

export async function revokeTeamMemberAccess(
  teamId: string,
  actorId: string,
  by: DeviceAccessChanger,
  deps: MemberRevocationDeps = memberRevocationDeps,
): Promise<void> {
  await deps.revokeTeamBoxStreams(teamId, actorId).catch(noteUnconfirmed(teamId, actorId))
  const granted = await deps.listGranted(teamId).catch(() => [])
  const others = granted.filter((device) => device.userId !== actorId)
  const theirs = granted.filter((device) => device.userId === actorId)

  await deps.revokeStreams(others, [actorId], teamId).catch(noteUnconfirmed(teamId, actorId))
  if (theirs.length > 0)
    await deps
      .revokeStreams(
        theirs,
        (await deps.memberIds(teamId)).filter((id) => id !== actorId),
        teamId,
        // Once ungranted below, the computer of someone who left may let no one in.
        { wait: true },
      )
      .catch(noteUnconfirmed(teamId, actorId))
  // Grants that name them end what they could reach as they drop them; those for everyone, here.
  await deps.endSignIns(teamId, by)
  await deps.dropFromGrants(teamId, actorId, by)
  await deps.dropOwnerGrants(teamId, actorId, by)
  const owner = await deps.teamOwner(teamId)

  if (owner && owner !== actorId) await deps.transferComputers(teamId, actorId, owner, by)
  await deps.dropTrusts(teamId, actorId)
}

/**
 * Forgets every team's trusts about one computer, for a computer
 * that is being deleted. Its id is the machine's own and survives a reinstall,
 * so leaving them would hand them to whatever registers under it next.
 */
export async function forgetDeviceShares(ownerId: string, deviceId: string): Promise<void> {
  await dropDeviceShareTrusts(ownerId, deviceId)
}
