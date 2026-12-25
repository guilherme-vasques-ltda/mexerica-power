import { call } from './client'
import {
  cancelBindingOAuth,
  listBindings,
  startBindingOAuth,
  unbindBinding,
} from './oauth-bindings'

import type { LinearIssueDetail } from '../../shared/types/linear-issue-detail.ts'
import type {
  AsanaAccount,
  JiraSite,
  LinearWorkspace,
  SentryAccount,
} from '../../shared/types/onprem-git.ts'
import type { BindingShare } from '../../src/lib/bindingShare'

// Aggregated connector inventory (GET /teams/:id/connectors). The full shape
// is typed renderer-side (TeamConnectorsBundle); electron passes it through —
// EXCEPT the CN providers: their backend views key bindings as `accountId`
// while the renderer types (and every consumer) use `id`. Without the
// rename the sidebar builds `integration:tencent:undefined` keys and cluster
// routes call the backend with a literal "undefined" accountId.
export async function listTeamConnectors(teamId: string): Promise<unknown> {
  const bundle = await call<Record<string, unknown>>(
    'GET',
    `/teams/${teamId}/connectors`,
    undefined,
    { timeoutMs: 60_000 },
  )
  const renameAccountId = (items: unknown): unknown =>
    Array.isArray(items)
      ? items.map((item) => {
          const record = item as Record<string, unknown>

          return { ...record, id: record.accountId ?? record.id }
        })
      : items

  return {
    ...bundle,
    tencent: renameAccountId(bundle.tencent),
    aliyun: renameAccountId(bundle.aliyun),
    volcengine: renameAccountId(bundle.volcengine),
    azure: renameAccountId(bundle.azure),
  }
}

export const listLinearWorkspaces = (teamId: string) =>
  listBindings<LinearWorkspace>(teamId, 'linear-workspaces', 'workspaces')

export const startLinearOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'linear-workspaces', share)

export const cancelLinearOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'linear-workspaces', state)

export const unbindLinear = (teamId: string, bindingId: string) =>
  unbindBinding(teamId, 'linear-workspaces', bindingId)

export async function getLinearIssue(
  teamId: string,
  bindingId: string,
  identifier: string,
): Promise<LinearIssueDetail> {
  return call<LinearIssueDetail>(
    'GET',
    `/teams/${teamId}/linear-workspaces/${encodeURIComponent(bindingId)}/issues/${encodeURIComponent(identifier)}`,
  )
}

export const listJiraSites = (teamId: string) =>
  listBindings<JiraSite>(teamId, 'jira-sites', 'sites')

export const startJiraOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'jira-sites', share)

export const cancelJiraOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'jira-sites', state)

export const unbindJira = (teamId: string, bindingId: string) =>
  unbindBinding(teamId, 'jira-sites', bindingId)

export const listAsanaAccounts = (teamId: string) =>
  listBindings<AsanaAccount>(teamId, 'asana-accounts', 'accounts')

export const startAsanaOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'asana-accounts', share)

export const cancelAsanaOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'asana-accounts', state)

export const unbindAsana = (teamId: string, bindingId: string) =>
  unbindBinding(teamId, 'asana-accounts', bindingId)

export const listSentryAccounts = (teamId: string) =>
  listBindings<SentryAccount>(teamId, 'sentry-accounts', 'accounts')

export const startSentryOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'sentry-accounts', share)

export const cancelSentryOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'sentry-accounts', state)

export const unbindSentry = (teamId: string, bindingId: string) =>
  unbindBinding(teamId, 'sentry-accounts', bindingId)
