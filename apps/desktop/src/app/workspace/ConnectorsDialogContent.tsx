// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { Suspense, lazy, useCallback, useState } from 'react'

import { t } from '../../i18n'
import { mcpServersQuery } from '../../lib/query/mcp-servers'
import { TeamHomeView } from '../../views/CloudViews'
import {
  connectorInfoActions,
  connectorInfoAttention,
  connectorInfoDisconnectAction,
} from '../scopeContent/connectorInfoActions'

import { useMainPageConnectorInfo } from './useMainPageConnectorInfo'

import type { ConnectorsDialogState } from './store/connectorsDialog'
import type { WorkspaceController } from './useWorkspaceController'
import type { ConnectorDetailRef } from '../../lib/appRoutes'
import type { UserInfo } from '../../types'
import type { ConnectorInfoContext } from '../scopeContent/connectorInfoActions'

const ConnectorInfoView = lazy(() =>
  import('../../views/ConnectorInfoView').then((m) => ({ default: m.ConnectorInfoView })),
)

const ignoreCount = () => {
  // The page shows no toolbar count for the list.
}

export function ConnectorsDialogContent({
  ws,
  user,
  teamId,
  shown,
  close,
  updateDialog,
  filter,
  onFilterChange,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
  shown: ConnectorsDialogState
  close: () => void
  updateDialog: (patch: Partial<ConnectorsDialogState>) => void
  filter: string
  onFilterChange: (filter: string) => void
}) {
  const setDetail = useCallback(
    (detail: ConnectorDetailRef | null) => updateDialog({ detail }),
    [updateDialog],
  )
  const info = useMainPageConnectorInfo(ws, teamId, close)
  const { openSettingsSection, stableOpenAgentChatWithPrompt, refreshConnectors } = ws
  // Settings and a new chat both open behind the dialog; close it to show them.
  const onOpenSettingsSection = (section: string) => {
    close()
    openSettingsSection(section)
  }
  const onOpenAgentChat = (prompt: string, options?: { send?: boolean }) => {
    close()
    stableOpenAgentChatWithPrompt(prompt, options)
  }
  const { detail } = shown
  // Once listed, the list stays behind a connection's page, so Back finds its search and filters.
  const [listed, setListed] = useState(!detail)

  if (!detail && !listed) setListed(true)
  const infoContext: ConnectorInfoContext = {
    ...info,
    connectorDetail: detail,
    onAccountsChanged: refreshConnectors,
  }

  const detailPage = detail && (
    <Suspense
      fallback={
        <p role="status" className="px-6 text-sm text-secondary">
          {t('Loading…')}
        </p>
      }
    >
      <ConnectorDetail
        ws={ws}
        user={user}
        info={infoContext}
        detail={detail}
        onDetailChange={setDetail}
        onOpenAgentChat={onOpenAgentChat}
        onOpenSettingsSection={onOpenSettingsSection}
      />
    </Suspense>
  )

  return (
    <>
      {detailPage}
      {listed && (
        <div className={detail ? 'hidden' : 'contents'}>
          <ConnectorsList
            ws={ws}
            info={infoContext}
            filter={filter}
            onFilterChange={onFilterChange}
            addIntegrationOpen={shown.addIntegrationOpen}
            onAddIntegrationOpenChange={(addIntegrationOpen) =>
              updateDialog({ addIntegrationOpen })
            }
            slackBindRequested={ws.slackBindRequested}
            onOpenAgentChat={onOpenAgentChat}
            onOpenSettingsSection={onOpenSettingsSection}
            onOpenConnectorInfo={setDetail}
          />
        </div>
      )}
    </>
  )
}

function ConnectorDetail({
  ws,
  user,
  info,
  detail,
  onDetailChange,
  onOpenAgentChat,
  onOpenSettingsSection,
}: {
  ws: WorkspaceController
  user: UserInfo
  info: ConnectorInfoContext
  detail: ConnectorDetailRef
  onDetailChange: (detail: ConnectorDetailRef | null) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
  onOpenSettingsSection: (section: string) => void
}) {
  return (
    <ConnectorInfoView
      teamId={info.scope.teamId}
      currentUserId={user.id}
      provider={detail.provider}
      connectorId={detail.connectorId}
      refreshKey={ws.connectorsRefreshKey}
      inAppActionsForConnection={(id) => connectorInfoActions(info, id)}
      disconnectActionForConnection={(id) => connectorInfoDisconnectAction(info, id)}
      onpremCluster={(id) => info.accounts?.onprem.find((cluster) => cluster.id === id)}
      attentionForConnection={(id) => connectorInfoAttention(info, id)}
      onExit={() => onDetailChange(null)}
      onConnectionsChanged={ws.refreshConnectors}
      onOpenAgentChat={onOpenAgentChat}
      onOpenSettingsSection={onOpenSettingsSection}
      onNameResolved={(name) =>
        name === detail.name ? undefined : onDetailChange({ ...detail, name })
      }
    />
  )
}

function ConnectorsList({
  ws,
  info,
  filter,
  onFilterChange,
  addIntegrationOpen,
  onAddIntegrationOpenChange,
  slackBindRequested,
  onOpenAgentChat,
  onOpenSettingsSection,
  onOpenConnectorInfo,
}: {
  ws: WorkspaceController
  info: ConnectorInfoContext
  filter: string
  onFilterChange: (filter: string) => void
  addIntegrationOpen: boolean
  onAddIntegrationOpenChange: (open: boolean) => void
  slackBindRequested: boolean
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
  onOpenSettingsSection: (section: string) => void
  onOpenConnectorInfo: (detail: ConnectorDetailRef) => void
}) {
  const { accounts } = info
  const isAdmin = ws.currentTeam?.role === 'ADMINISTRATOR'
  const mcpServers = useQuery({ ...mcpServersQuery(info.scope.teamId), enabled: isAdmin }).data

  return (
    <TeamHomeView
      teamId={info.scope.teamId}
      databaseConnections={info.databaseConnections ?? []}
      awsAccounts={accounts?.aws ?? []}
      gcpProjects={accounts?.gcp ?? []}
      cloudflareAccounts={accounts?.cloudflare ?? []}
      linodeAccounts={accounts?.linode ?? []}
      hetznerAccounts={accounts?.hetzner ?? []}
      vantaIntegrations={accounts?.vanta ?? []}
      secureframeIntegrations={accounts?.secureframe ?? []}
      sonarqubeIntegrations={accounts?.sonarqube ?? []}
      notionIntegrations={accounts?.notion ?? []}
      figmaIntegrations={accounts?.figma ?? []}
      supabaseIntegrations={accounts?.supabase ?? []}
      vercelIntegrations={accounts?.vercel ?? []}
      canvaIntegrations={accounts?.canva ?? []}
      onpremClusters={accounts?.onprem ?? []}
      upstashAccounts={accounts?.upstash ?? []}
      resendIntegrations={accounts?.resend ?? []}
      trelloIntegrations={accounts?.trello ?? []}
      instaboxAccounts={accounts?.instabox ?? []}
      tencentAccounts={accounts?.tencent ?? []}
      aliyunAccounts={accounts?.aliyun ?? []}
      volcengineAccounts={accounts?.volcengine ?? []}
      huaweiAccounts={accounts?.huawei ?? []}
      azureAccounts={accounts?.azure ?? []}
      betterStackIntegrations={accounts?.betterstack ?? []}
      uptimeKumaInstances={accounts?.uptimeKuma ?? []}
      tailscaleClients={accounts?.tailscale ?? []}
      zeaburProviders={accounts?.zeabur ?? []}
      githubInstallations={info.githubInstallations}
      gitlabBindings={info.gitlabBindings}
      grafanaInstances={info.grafanaInstances}
      linearWorkspaces={accounts?.linear ?? []}
      jiraSites={accounts?.jira ?? []}
      asanaAccounts={accounts?.asana ?? []}
      sentryAccounts={accounts?.sentry ?? []}
      posthogIntegrations={accounts?.posthog ?? []}
      plaudAccounts={accounts?.plaud ?? []}
      mcpServers={mcpServers}
      discordConnection={accounts?.discordConnection ?? null}
      slackInstallation={accounts?.slackInstallation ?? null}
      slackLinkedChannels={accounts?.slackLinkedChannels ?? null}
      larkInstallation={accounts?.larkInstallation ?? null}
      loading={!accounts}
      filter={filter}
      onFilterChange={onFilterChange}
      refreshKey={ws.connectorsRefreshKey}
      onCount={ignoreCount}
      onOpenAgentChat={onOpenAgentChat}
      addIntegrationOpen={addIntegrationOpen}
      onAddIntegrationOpenChange={onAddIntegrationOpenChange}
      slackBindRequested={slackBindRequested}
      onSlackBindHandled={ws.handleSlackBindRequested}
      onOpenSettingsSection={onOpenSettingsSection}
      onOpenConnectorInfo={onOpenConnectorInfo}
      onChanged={ws.refreshConnectors}
    />
  )
}
