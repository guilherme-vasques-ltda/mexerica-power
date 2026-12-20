import { emptyNavigation } from '../../../lib/app-routes/parseShared.ts'
import { CONNECTOR_INFO_LABELS } from '../../../lib/app-routes/types.ts'
import { connectorParentRef, isConnectorsPage } from '../../../lib/connectorScopeCrumb.ts'

import { retargetWorkspaceTabToNavigation } from '../../workspaceTabFactory.ts'

import { MAIN_PAGE_BUCKET_KEY, selectScope } from './workspaceState.ts'

import type { TabUpdater } from './workspaceActions'
import type { TabBucket, WorkspaceState } from './workspaceState'
import type { ConnectorDetailRef, ConnectorInfoProvider } from '../../../lib/app-routes/types.ts'
import type { ConnectorParentKind } from '../../../lib/connectorScopeCrumb.ts'
import type { Scope } from '../../../types'
import type { WorkspaceTabState } from '../../workspaceTabState'

/** A request to show Connectors: the list, or one connector's detail. The
 *  store turns it into the main page (`openConnectorsRequest`) right away. */
export type ConnectorsDialogState = {
  detail: ConnectorDetailRef | null
  addIntegrationOpen: boolean
}

export function connectorsDialogFor(
  detail: ConnectorDetailRef | null = null,
  addIntegrationOpen = false,
): ConnectorsDialogState {
  return { detail, addIntegrationOpen }
}

/** The dialog a navigation to Connectors asks for: a link, or a tab update. */
export function connectorsDialogOf(navigation: {
  connectorDetail?: ConnectorDetailRef | null
  addIntegrationOpen?: boolean
}): ConnectorsDialogState {
  return connectorsDialogFor(navigation.connectorDetail, navigation.addIntegrationOpen)
}

/** The connector-info provider behind each parent kind. Databases are left
 *  out: their detail is per engine, and the scope does not name the engine. */
const PARENT_INFO_PROVIDERS: Partial<Record<ConnectorParentKind, ConnectorInfoProvider>> = {
  'onprem-cluster': 'onprem-k8s',
  'aws-account': 'aws',
  'gcp-project': 'gcp',
  'azure-subscription': 'azure',
  'cloudflare-account': 'cloudflare',
  'linode-account': 'linode',
  'hetzner-account': 'hetzner',
  'tencent-account': 'tencent',
  'aliyun-account': 'aliyun',
  'volcengine-account': 'volcengine',
  'betterstack-integration': 'betterstack',
  'uptime-kuma-instance': 'uptime-kuma',
  'tailscale-client': 'tailscale',
  'zeabur-provider': 'zeabur',
}

/** The Connectors detail for the connector a resource scope hangs off, or
 *  null when there is none to name (the Connectors list then opens). */
export function connectorDetailForScope(scope: Scope): ConnectorDetailRef | null {
  const parent = connectorParentRef(scope)
  const provider = parent ? PARENT_INFO_PROVIDERS[parent.kind] : undefined

  if (!parent || !provider) return null

  return { provider, connectorId: parent.id, name: CONNECTOR_INFO_LABELS[provider] }
}

function isConnectorsTab(tab: WorkspaceTabState): boolean {
  return isConnectorsPage(tab.scope, tab.active)
}

/** A bucket's tabs with every new arrival on Connectors put back as it was
 *  (or dropped, when the tab is new), and the arrival the dialog opens for. */
function revertConnectorsTabs(
  bucket: TabBucket,
  before: TabBucket | undefined,
): { tabs: WorkspaceTabState[]; diverted: WorkspaceTabState | null } {
  const tabs: WorkspaceTabState[] = []
  let diverted: WorkspaceTabState | null = null

  for (const tab of bucket.tabs) {
    const kept = before?.tabs.find((item) => item.id === tab.id)

    if (!isConnectorsTab(tab) || tab === kept) {
      tabs.push(tab)
      continue
    }
    if (kept && !isConnectorsTab(kept)) tabs.push(kept)
    if (!diverted || tab.id === bucket.activeTabId) diverted = tab
  }

  return { tabs, diverted }
}

/** The main page's tab moved onto Connectors, on the connector the request names. */
export function connectorsPageTab(
  tab: WorkspaceTabState,
  request: ConnectorsDialogState,
): WorkspaceTabState {
  return retargetWorkspaceTabToNavigation(
    tab,
    emptyNavigation({ kind: 'team', teamId: tab.scope.teamId }, 'team.integrations', {
      connectorDetail: request.detail,
      addIntegrationOpen: request.addIntegrationOpen,
    }),
  )
}

/**
 * Connectors is a page of the main page only, like Plugins. A dock tab that
 * lands on it — a breadcrumb, a page's "Add a connector" link, Back into an
 * old entry — is put back as it was (a new tab is dropped) and the main page
 * opens on the connector the tab named instead.
 */
export function divertConnectorsPage(prev: WorkspaceState, next: WorkspaceState): WorkspaceState {
  // A bucket left with no tab goes back to how it was, or away if it is new.
  const settled: Record<string, TabBucket | undefined> = {}
  let diverted: WorkspaceTabState | null = null

  for (const [key, bucket] of Object.entries(next.buckets)) {
    if (key === MAIN_PAGE_BUCKET_KEY) continue
    if (bucket === prev.buckets[key] || !bucket.tabs.some(isConnectorsTab)) continue
    const before = prev.buckets[key] as TabBucket | undefined
    const { tabs, diverted: arrival } = revertConnectorsTabs(bucket, before)

    if (!arrival) continue
    diverted = arrival
    const activeTabId = tabs.some((tab) => tab.id === bucket.activeTabId)
      ? bucket.activeTabId
      : (before?.activeTabId ?? null)

    settled[key] =
      tabs.length === 0
        ? before
        : { ...bucket, tabs, activeTabId, dockOpen: before?.dockOpen ?? false }
  }
  if (!diverted) return next
  const buckets = Object.fromEntries(
    Object.entries({ ...next.buckets, ...settled }).filter(
      (entry): entry is [string, TabBucket] => entry[1] !== undefined,
    ),
  )

  return {
    ...next,
    buckets,
    connectorsDialog: connectorsDialogOf(diverted),
  }
}

/** A request for Connectors opens it as the main page, the way Plugins opens. */
export function openConnectorsRequest(
  state: WorkspaceState,
  openMainPage: (state: WorkspaceState, teamId: string, updater: TabUpdater) => WorkspaceState,
): WorkspaceState {
  const request = state.connectorsDialog

  if (!request) return state
  const cleared = { ...state, connectorsDialog: null }
  const teamId = selectScope(cleared)?.teamId

  return teamId ? openMainPage(cleared, teamId, (tab) => connectorsPageTab(tab, request)) : cleared
}
