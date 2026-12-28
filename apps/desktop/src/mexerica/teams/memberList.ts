// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'

import type { TeamInvitation, TeamMember } from '../../types'
import type { MemberRow } from '../../views/members/memberRows'

/** Servers predating isOwner still return ownerID in the team list. */
export async function loadTeamMembers(teamId: string) {
  const members = await api.atlasListTeamMembers(teamId)

  if (!members.length || members.some((member) => member.isOwner != null)) return members
  const list = await api.atlasListTeams()
  const owner = list.find((team) => team.id === teamId)?.ownerID

  return members.map((item) => ({ ...item, isOwner: item.id === owner }))
}

export function teamMemberRows(members: TeamMember[], invitations: TeamInvitation[]): MemberRow[] {
  const memberEmails = new Set(members.map((member) => member.email.toLowerCase()))
  const rows = members.map<MemberRow>((member) => ({ kind: 'member', member }))

  // Legacy pending invites for members must remain available for cancellation.
  for (const invitation of invitations) {
    if (invitation.acceptedAt || invitation.rejectedAt) continue
    const alreadyMember = memberEmails.has(invitation.inviteeEmail.toLowerCase())

    rows.push({ kind: 'invitation', invitation: { ...invitation, alreadyMember } })
  }

  return rows
}
