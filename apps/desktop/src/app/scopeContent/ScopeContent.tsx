// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MessageSquare } from 'lucide-react'
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { useClusterAccessProbe } from '../../hooks/useClusterAccessProbe'
import { t } from '../../i18n'
import { isDatabaseEngineReleased } from '../../lib/databaseRelease'
import { selectedAwsRoleId, selectedGcpServiceAccountId } from '../accountScopes'
import { activeNavItemFor } from '../navItems'
import { PageMeta } from '../pageMeta'

import { ScopeSectionView } from './ScopeSectionView'
import { selectScopeSectionKey } from './sectionDispatch'

import type { ScopeContentProps, ScopeRenderContext } from './context'

export function ScopeContent(props: ScopeContentProps) {
  const {
    scope,
    active,
    kubeconfigContext,
    databaseConnections,
    grafanaInstance,
    sshTerminal,
    accounts,
    onSelectActive,
    onExitToConnectors,
  } = props
  // Probe in-cluster access once per resolved kubeconfig context. When the
  // identity is authenticated but has NO in-cluster RBAC (every list call
  // 403s — e.g. a VKE role the cluster creator hasn't authorized yet), the
  // cluster routes below render a guided authorization mask instead of raw
  // 403 JSON and empty tables.
  const clusterAccess = useClusterAccessProbe(scope.kind === 'cluster' ? kubeconfigContext : null)
  const scopedDatabaseConnection =
    scope.kind === 'database-connection' && databaseConnections
      ? databaseConnections.find((connection) => connection.id === scope.connectionId)
      : undefined

  // If we land on the dashboards route without a picked instance (e.g. after a
  // hard reload), bounce the user back to the picker. Done in an effect to
  // avoid mutating Workspace state while ScopeContent is rendering.
  useEffect(() => {
    if (sshTerminal) return
    if (scope.kind === 'aws-account' && active === 'aws.iam') {
      onSelectActive('aws.roles')

      return
    }
    if (
      (active === 'observability.dashboards' ||
        active === 'observability.alerts' ||
        active === 'observability.datasources') &&
      !grafanaInstance
    ) {
      onSelectActive('team.observability')
    }
  }, [active, grafanaInstance, onSelectActive, scope.kind, sshTerminal])

  // Deep links and restored tabs can outlive a release gate. Do not mount an
  // unreleased database engine's detail view even when the connection remains
  // present in backend data.
  useEffect(() => {
    if (scope.kind !== 'database-connection' || databaseConnections === undefined) {
      return
    }
    if (scopedDatabaseConnection && isDatabaseEngineReleased(scopedDatabaseConnection.engine)) {
      return
    }
    toast.error(
      scopedDatabaseConnection ? t('Database engine unavailable') : t('Database unavailable'),
      scopedDatabaseConnection
        ? t('This database engine is not available in the current release.')
        : t('This database connection no longer exists or is unavailable.'),
    )
    onExitToConnectors()
  }, [databaseConnections, onExitToConnectors, scope.kind, scopedDatabaseConnection])

  const activeNavItem = activeNavItemFor(scope, active)
  const renderPage = (
    pageKey: string,
    title: string,
    icon: React.ReactNode,
    content: React.ReactNode,
  ) => (
    <PageMeta pageKey={pageKey} title={title} icon={icon}>
      {content}
    </PageMeta>
  )
  const renderActiveNavPage = (
    fallbackTitle: string,
    fallbackIcon: React.ReactNode,
    content: React.ReactNode,
  ) =>
    renderPage(
      active,
      activeNavItem?.label ?? fallbackTitle,
      activeNavItem?.icon ?? fallbackIcon,
      content,
    )

  // Inline fast-paths avoid loading teamPages.tsx for the active chat tab or a
  // Grafana route that is immediately redirected by the effect above.
  if (!sshTerminal && scope.kind === 'team' && active === 'team.agent') {
    return renderPage(
      'team.agent',
      t('Task'),
      <MessageSquare className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      null,
    )
  }
  if (
    !sshTerminal &&
    (active === 'observability.dashboards' ||
      active === 'observability.alerts' ||
      active === 'observability.datasources') &&
    !grafanaInstance
  ) {
    return null
  }

  const ctx: ScopeRenderContext = {
    ...props,
    renderPage,
    renderActiveNavPage,
    clusterAccess,
    scopedDatabaseConnection,
    awsRoleId: selectedAwsRoleId(scope, accounts),
    gcpServiceAccountId: selectedGcpServiceAccountId(scope, accounts),
  }
  const section = selectScopeSectionKey(ctx)

  if (!section) return null

  return <ScopeSectionView section={section} ctx={ctx} />
}
