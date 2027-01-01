// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { mergeIfChanged } from '../../lib/mergeIfChanged'
import { enterWorkTreeTeam } from '../../mexerica/work-tree/memory'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useGitlabNamespaces, useTeamConnectors } from '../../mexerica/connectors/team-resources'

import type {
  WorkspaceInvitationsArgs,
  WorkspaceInvitationsResult,
} from './useWorkspaceInvitations'

export type WorkspaceTeamResourcesArgs = WorkspaceInvitationsArgs & WorkspaceInvitationsResult

export function useWorkspaceTeamResources(a: WorkspaceTeamResourcesArgs) {
  const {
    setAccountsByTeam,
    activeTabId,
    setGrafanaInstancesByTeam,
    setGithubInstallationsByTeam,
    setGitlabBindingsByTeam,
    setGitlabNamespacesByTeam,
    scope,
    teams,
    updateTab,
  } = a

  const teamId = scope?.teamId
  const { data: bundle, error, isFetching } = useTeamConnectors(teamId ?? '')
  const { data: namespaces, isError } = useGitlabNamespaces(teamId ?? '')
  const previousTeams = useRef(teams)

  // Each team has its own access rules. Discard privileged snapshots on a
  // membership change, even for a team parked in another dock.
  useEffect(() => {
    const before = previousTeams.current

    previousTeams.current = teams
    if (before === teams) return
    const byId = new Map(teams.map((team) => [team.id, team]))

    for (const team of before) {
      const next = byId.get(team.id)

      if (!next) queryClient.removeQueries({ queryKey: queryKeys.teamResources(team.id) })
      else if (next.role !== team.role || next.isOwner !== team.isOwner) {
        void queryClient.resetQueries({ queryKey: queryKeys.teamResources(team.id) })
      }
    }
  }, [teams])

  // Reactivating a tab bumps its own refreshKey. Team data only needs
  // another read if it has gone stale since the last activation.
  useEffect(() => {
    if (teamId) {
      enterWorkTreeTeam(teamId)
      void queryClient.refetchQueries(
        { queryKey: queryKeys.teamResources(teamId), type: 'active', stale: true },
        { cancelRefetch: false },
      )
    }
  }, [teamId, activeTabId])

  useEffect(() => {
    if (error) toast.apiError(t('Failed to load connectors'), error)
  }, [error])

  useEffect(() => {
    if (!isFetching || !activeTabId || scope?.kind !== 'team') return
    // Only the indicator belongs to the tab. Defer it past the click and
    // clear the old tab's indicator even when another tab finishes the read.
    let timer: number | undefined
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        updateTab(activeTabId, (tab) => (tab.viewLoading ? tab : { ...tab, viewLoading: true }))
      }, 0)
    })

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      if (timer !== undefined) {
        updateTab(activeTabId, (tab) => (tab.viewLoading ? { ...tab, viewLoading: false } : tab))
      }
    }
  }, [isFetching, activeTabId, scope?.kind, updateTab])

  useEffect(() => {
    if (!teamId) return
    // Older servers may omit newer providers. Keep the maps that also
    // supply inactive panes, without reapplying them on every activation.
    setAccountsByTeam((prev) =>
      mergeIfChanged(
        prev,
        teamId,
        bundle
          ? {
              aws: bundle.aws ?? [],
              gcp: bundle.gcp ?? [],
              cloudflare: bundle.cloudflare ?? [],
              linode: bundle.linode ?? [],
              hetzner: bundle.hetzner ?? [],
              vanta: bundle.vanta ?? [],
              secureframe: bundle.secureframe ?? [],
              sonarqube: bundle.sonarqube ?? [],
              notion: bundle.notion ?? [],
              onprem: bundle.onprem ?? [],
              upstash: bundle.upstash ?? [],
              resend: bundle.resend ?? [],
              trello: bundle.trello ?? [],
              instabox: bundle.instabox ?? [],
              tencent: bundle.tencent ?? [],
              aliyun: bundle.aliyun ?? [],
              volcengine: bundle.volcengine ?? [],
              huawei: bundle.huawei ?? [],
              azure: bundle.azure ?? [],
              betterstack: bundle.betterstack ?? [],
              uptimeKuma: bundle.uptimeKuma ?? [],
              tailscale: bundle.tailscale ?? [],
              zeabur: bundle.zeabur ?? [],
              linear: bundle.linear ?? [],
              jira: bundle.jira ?? [],
              asana: bundle.asana ?? [],
              sentry: bundle.sentry ?? [],
              posthog: bundle.posthog ?? [],
              plaud: bundle.plaud ?? [],
              figma: bundle.figma ?? [],
              supabase: bundle.supabase ?? [],
              vercel: bundle.vercel ?? [],
              canva: bundle.canva ?? [],
              discordConnection: bundle.discord ?? null,
              slackInstallation: bundle.slack?.installation ?? null,
              slackLinkedChannels: bundle.slack?.linkedChannels ?? null,
              larkInstallation: bundle.lark?.installation ?? null,
            }
          : undefined,
      ),
    )
    setGithubInstallationsByTeam((prev) => mergeIfChanged(prev, teamId, bundle?.github))
    setGitlabBindingsByTeam((prev) => mergeIfChanged(prev, teamId, bundle?.gitlab))
    setGrafanaInstancesByTeam((prev) => mergeIfChanged(prev, teamId, bundle?.grafana))
  }, [
    teamId,
    bundle,
    setAccountsByTeam,
    setGithubInstallationsByTeam,
    setGitlabBindingsByTeam,
    setGrafanaInstancesByTeam,
  ])

  useEffect(() => {
    if (!teamId) return
    setGitlabNamespacesByTeam((prev) =>
      mergeIfChanged(prev, teamId, namespaces ?? (isError ? [] : undefined)),
    )
  }, [teamId, namespaces, isError, setGitlabNamespacesByTeam])

  return {
    teamId,
  }
}

export type WorkspaceTeamResourcesResult = ReturnType<typeof useWorkspaceTeamResources>
