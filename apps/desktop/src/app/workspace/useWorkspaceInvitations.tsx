// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { roleLabel } from '../../views/members/memberRows'

import { selectScope } from './store/workspaceState'

import type { WorkspaceTeamsSyncArgs, WorkspaceTeamsSyncResult } from './useWorkspaceTeamsSync'

import type { AtlasTeam, TeamRole } from '../../types'

export type WorkspaceInvitationsArgs = WorkspaceTeamsSyncArgs & WorkspaceTeamsSyncResult

export function useWorkspaceInvitations(a: WorkspaceInvitationsArgs) {
  const {
    pendingInvitations,
    loadTeamsTokenRef,
    setTeams,
    setTeamsLoading,
    setPendingInvitations,
    setEc2InstancesByAccount,
    setLightsailInstancesByAccount,
    setGceInstancesByProject,
    workspaceStore,
    setLandingCelebration,
    bootstrapTeams,
    invitationsFetchTokenRef,
    applyPendingInvitations,
  } = a

  // A confirmed write is final. Retry only the lists, independently, including when
  // the user has already continued into the workspace.
  const refresh = useCallback(
    function refresh(teamList = true) {
      const token = ++invitationsFetchTokenRef.current
      const failed = (error: unknown) =>
        toast.apiError(t('Could not load teams'), error, {
          fallback: t('Check your connection and try again.'),
          action: { label: t('Refresh teams'), onClick: () => refresh() },
        })

      void api.atlasListMyInvitations().then(
        (items) => {
          if (token === invitationsFetchTokenRef.current) applyPendingInvitations(items)
        },
        (error) => {
          if (token === invitationsFetchTokenRef.current) failed(error)
        },
      )
      if (!teamList) return
      // A successful join supersedes any foreground load, including its spinner.
      const teamToken = ++loadTeamsTokenRef.current

      setTeamsLoading(false)

      void api.atlasListTeams().then(
        (items) => {
          if (teamToken === loadTeamsTokenRef.current) bootstrapTeams(items)
        },
        (error) => {
          if (teamToken === loadTeamsTokenRef.current) failed(error)
        },
      )
    },
    [
      applyPendingInvitations,
      bootstrapTeams,
      invitationsFetchTokenRef,
      loadTeamsTokenRef,
      setTeamsLoading,
    ],
  )

  const joined = useCallback(
    (team: AtlasTeam, alreadyMember?: boolean, proposed?: TeamRole) => {
      const role = team.role ?? 'EDITOR'
      const actual = roleLabel(role)
      const description =
        proposed && proposed !== role
          ? t('Your invitation was for {invited}. Your role is {actual}.', {
              invited: roleLabel(proposed),
              actual,
            })
          : t('Role: {role}', { role: actual })

      toast.success(
        alreadyMember
          ? t('You already belong to this team.')
          : t('You joined as {role}.', { role: actual }),
        (proposed && proposed !== role) || alreadyMember ? description : team.name,
      )
      setPendingInvitations((items) => items.filter((item) => item.teamId !== team.id))
      if (!selectScope(workspaceStore.getState())) {
        bootstrapTeams([team])
      } else {
        setTeams((prev) =>
          prev.some((item) => item.id === team.id)
            ? prev.map((item) => (item.id === team.id ? { ...item, role } : item))
            : [...prev, team],
        )
      }
      if (!alreadyMember) setLandingCelebration(true)
      refresh()
    },
    [
      bootstrapTeams,
      refresh,
      setLandingCelebration,
      setPendingInvitations,
      setTeams,
      workspaceStore,
    ],
  )

  const acceptInvitation = useCallback(
    async (invitationId: string): Promise<string> => {
      const invitation = pendingInvitations.find((item) => item.id === invitationId)
      const accepted = await api.atlasAcceptInvitation(invitationId)

      joined(
        {
          name: t('Your team'),
          ...(accepted.team ?? invitation?.team),
          id: accepted.teamId,
          role: accepted.role ?? 'EDITOR',
        },
        accepted.alreadyMember,
        invitation?.role,
      )

      return accepted.teamId
    },
    [joined, pendingInvitations],
  )

  const joinDiscoverableTeam = useCallback(
    async (teamId: string) => {
      const invite = pendingInvitations.find((item) => item.teamId === teamId)

      if (invite) {
        await acceptInvitation(invite.id)

        return
      }
      const { alreadyMember, ...team } = await api.atlasJoinDiscoverableTeam(teamId)

      joined(team, alreadyMember)
    },
    [acceptInvitation, joined, pendingInvitations],
  )

  const rejectInvitation = useCallback(
    async (invitationId: string) => {
      await api.atlasRejectInvitation(invitationId)
      setPendingInvitations((items) => items.filter((item) => item.id !== invitationId))
      refresh(false)
    },
    [refresh, setPendingInvitations],
  )

  const loadEc2InstancesForAccount = useCallback(
    (teamId: string, accountId: string) => {
      const key = `${teamId}/${accountId}`

      setEc2InstancesByAccount((prev) => (prev[key] === undefined ? { ...prev, [key]: [] } : prev))
      api
        .atlasListAwsEc2Instances(teamId, accountId)
        .then((items) => setEc2InstancesByAccount((p) => ({ ...p, [key]: items })))
        .catch(() => {})
    },
    [setEc2InstancesByAccount],
  )
  const loadLightsailInstancesForAccount = useCallback(
    (teamId: string, accountId: string) => {
      const key = `${teamId}/${accountId}`

      setLightsailInstancesByAccount((prev) =>
        prev[key] === undefined ? { ...prev, [key]: [] } : prev,
      )
      api
        .atlasListAwsLightsailInstances(teamId, accountId)
        .then((items) => setLightsailInstancesByAccount((p) => ({ ...p, [key]: items })))
        .catch(() => {})
    },
    [setLightsailInstancesByAccount],
  )
  const loadGceInstancesForProject = useCallback(
    (teamId: string, projectId: string) => {
      const key = `${teamId}/${projectId}`

      setGceInstancesByProject((prev) => (prev[key] === undefined ? { ...prev, [key]: [] } : prev))
      api
        .atlasListGcpComputeInstances(teamId, projectId)
        .then((items) => setGceInstancesByProject((p) => ({ ...p, [key]: items })))
        .catch(() => {})
    },
    [setGceInstancesByProject],
  )

  return {
    joinDiscoverableTeam,
    acceptInvitation,
    rejectInvitation,
    loadEc2InstancesForAccount,
    loadLightsailInstancesForAccount,
    loadGceInstancesForProject,
  }
}

export type WorkspaceInvitationsResult = ReturnType<typeof useWorkspaceInvitations>
