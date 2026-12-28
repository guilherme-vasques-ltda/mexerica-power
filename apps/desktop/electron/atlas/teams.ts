// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { call } from './client.ts'

import type {
  AtlasTeam,
  DiscoverableTeam,
  SidebarFavoriteCloudEntry,
  SidebarFavoritesCloudSnapshot,
  TeamInvitation,
  TeamMember,
  TeamRole,
} from '../../src/types/team.ts'

export type { BindingAccess } from '../../shared/types/k8s-core.ts'
export type { SidebarFavoriteCloudEntry, TeamRole } from '../../src/types/team.ts'

export async function listTeams(): Promise<AtlasTeam[]> {
  // Team discovery is the desktop bootstrap gate. The shared development
  // Mongo replica can take well over the global 15s request budget while its
  // Tailscale path is relayed, so let the backend finish instead of leaving the
  // entire app on an opaque IPC timeout screen.
  const data = await call<{ teams: AtlasTeam[] }>('GET', '/teams', undefined, { timeoutMs: 60_000 })

  return data.teams ?? []
}

export async function createTeam(name: string): Promise<AtlasTeam> {
  const data = await call<{ team: AtlasTeam }>('POST', '/teams', { name }, { retry: false })

  return data.team
}

export async function getSidebarFavorites(teamId: string): Promise<SidebarFavoritesCloudSnapshot> {
  return call('GET', `/teams/${encodeURIComponent(teamId)}/favorites`)
}

export async function putSidebarFavorites(
  teamId: string,
  entries: SidebarFavoriteCloudEntry[],
  expectedRevision: number,
): Promise<SidebarFavoritesCloudSnapshot> {
  return call(
    'PUT',
    `/teams/${encodeURIComponent(teamId)}/favorites`,
    { entries, expectedRevision },
    { retry: false },
  )
}

export async function getTeamActivity(teamId: string, range: string): Promise<unknown> {
  return call(
    'GET',
    `/teams/${encodeURIComponent(teamId)}/agent-activity?range=${encodeURIComponent(range)}`,
  )
}

export type AgentStatsQuery = { range: string; scope: string; timeZone: string }

export async function getAgentStats(teamId: string, query: AgentStatsQuery): Promise<unknown> {
  return call(
    'GET',
    `/teams/${encodeURIComponent(teamId)}/agent-stats?${new URLSearchParams(query).toString()}`,
  )
}

/** Team token usage grouped by one dimension and/or a time bucket; members get only their own. */
export async function queryTeamUsage(
  teamId: string,
  query: Record<string, string>,
): Promise<unknown> {
  return call(
    'GET',
    `/teams/${encodeURIComponent(teamId)}/usage/query?${new URLSearchParams(query).toString()}`,
  )
}

/** Each runtime's fallback in the team, by runtime id. */
export async function getRuntimeFallback(teamId: string): Promise<unknown> {
  return call('GET', `/teams/${encodeURIComponent(teamId)}/runtime-fallbacks`)
}

/** Null clears the runtime's fallback. */
export async function putRuntimeFallback(
  teamId: string,
  runtimeId: string,
  fallbackRuntimeId: string | null,
): Promise<unknown> {
  return call(
    'PUT',
    `/teams/${encodeURIComponent(teamId)}/runtime-fallbacks/${encodeURIComponent(runtimeId)}`,
    { fallbackRuntimeId },
    { retry: false },
  )
}

export async function getHomeLayout(teamId: string): Promise<unknown> {
  return call('GET', `/teams/${encodeURIComponent(teamId)}/home-layout`)
}

/** `scope: 'team'` is the administrator-set default; a null layout removes it. */
export async function putHomeLayout(
  teamId: string,
  scope: 'personal' | 'team',
  layout: unknown,
): Promise<void> {
  await call(
    'PUT',
    `/teams/${encodeURIComponent(teamId)}/home-layout/${scope}`,
    { layout },
    { retry: false },
  )
}

export async function updateTeam(teamId: string, input: { name: string }): Promise<AtlasTeam> {
  return call<AtlasTeam>('PATCH', `/teams/${teamId}`, input, { retry: false })
}

/** Uploads an already-cropped icon (the backend re-encodes it), or removes it with `null`. */
export async function setTeamAvatar(teamId: string, image: Uint8Array | null): Promise<AtlasTeam> {
  return image
    ? call<AtlasTeam>('PUT', `/teams/${teamId}/avatar`, image, { retry: false })
    : call<AtlasTeam>('DELETE', `/teams/${teamId}/avatar`, undefined, { retry: false })
}

// Enables/disables workspace discovery for the acting admin's own email
// domain; the backend derives the domain from the caller, never free-form.
export async function setTeamEmailDomainDiscovery(
  teamId: string,
  enabled: boolean,
): Promise<AtlasTeam> {
  return call<AtlasTeam>(
    'PUT',
    `/teams/${teamId}/allowed-email-domains`,
    { enabled },
    { retry: false },
  )
}

export async function listDiscoverableTeams(): Promise<DiscoverableTeam[]> {
  const data = await call<{ teams: DiscoverableTeam[] }>('GET', '/teams/discoverable')

  return data.teams ?? []
}

export async function joinDiscoverableTeam(teamId: string) {
  const data = await call<{ team: AtlasTeam; alreadyMember?: boolean }>(
    'POST',
    `/teams/discoverable/${teamId}/join`,
    undefined,
    {
      retry: false,
    },
  )

  return { ...data.team, alreadyMember: data.alreadyMember }
}

export async function listTeamMembers(
  teamId: string,
  includeRemoved = false,
): Promise<TeamMember[]> {
  const path = includeRemoved
    ? `/teams/${teamId}/members?includeRemoved=true`
    : `/teams/${teamId}/members`
  const data = await call<{ members: TeamMember[] }>('GET', path)

  return data.members ?? []
}

async function pendingInvitations(path: string): Promise<TeamInvitation[]> {
  const pending: TeamInvitation[] = []
  const seen = new Set<string>()
  let cursor: string | undefined

  do {
    const query = new URLSearchParams({ pending: 'true' })

    if (cursor) query.set('cursor', cursor)
    const page = await call<{ invitations: TeamInvitation[]; nextCursor?: string }>(
      'GET',
      `${path}?${query.toString()}`,
    )

    // Older servers ignore pending and include the invitation history.
    pending.push(...(page.invitations ?? []).filter((item) => !item.acceptedAt && !item.rejectedAt))
    cursor = page.nextCursor
    if (cursor && seen.has(cursor)) throw new Error('Repeated invitation cursor')
    if (cursor) seen.add(cursor)
  } while (cursor)

  return pending
}

export function listTeamInvitations(teamId: string): Promise<TeamInvitation[]> {
  return pendingInvitations(`/teams/${teamId}/invitations`)
}

export async function cancelTeamInvitation(
  teamId: string,
  invitationId: string,
): Promise<TeamInvitation> {
  const data = await call<{ invitation: TeamInvitation }>(
    'DELETE',
    `/teams/${teamId}/invitations/${invitationId}`,
    undefined,
    { retry: false },
  )

  return data.invitation
}

export async function removeTeamMember(teamId: string, memberId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/members/${memberId}`, undefined, { retry: false })
}

// Disband the team (owner-only, enforced by the backend).
export async function deleteTeam(teamId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}`, undefined, { retry: false })
}

// Self-leave: the acting user removes their own membership.
export async function leaveTeam(teamId: string): Promise<void> {
  await call<void>('POST', `/teams/${teamId}/leave`, undefined, { retry: false })
}

export async function transferTeamOwnership(teamId: string, userId: string): Promise<void> {
  await call<void>(
    'POST',
    `/teams/${encodeURIComponent(teamId)}/transfer-ownership`,
    { userId },
    { retry: false },
  )
}

export async function updateTeamMemberRole(
  teamId: string,
  memberId: string,
  role: TeamRole,
): Promise<TeamMember> {
  const data = await call<{ member: TeamMember }>(
    'PATCH',
    `/teams/${teamId}/members/${memberId}`,
    { role },
    { retry: false },
  )

  return data.member
}

export function listMyInvitations(): Promise<TeamInvitation[]> {
  return pendingInvitations('/invitations')
}

export async function acceptInvitation(invitationId: string): Promise<TeamInvitation> {
  const data = await call<{ invitation: TeamInvitation }>(
    'POST',
    `/invitations/${invitationId}/accept`,
    undefined,
    { retry: false },
  )

  return data.invitation
}

export async function rejectInvitation(invitationId: string): Promise<TeamInvitation> {
  const data = await call<{ invitation: TeamInvitation }>(
    'POST',
    `/invitations/${invitationId}/reject`,
    undefined,
    { retry: false },
  )

  return data.invitation
}
