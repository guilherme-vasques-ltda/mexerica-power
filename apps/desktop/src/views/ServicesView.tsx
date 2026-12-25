import { Network } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { Table } from '../components/Table'
import { useReportLoading } from '../components/useReportLoading'
import { useRequiredKubeContext } from '../hooks/useKubeContext'
import { useWatchedList } from '../hooks/useWatchedList'
import { t } from '../i18n'
import { useK8sKindRowMenu } from '../lib/k8sResourceActions'
import { AGE_DESC_SORT } from '../lib/tableSort'

import { ageColumn, nameColumn, namespaceColumn } from './k8sColumns'
import { PortForwardDialog } from './PortForwardDialog'

import type { ContextMenuItem } from '../components/ContextMenu'
import type { ServiceItem } from '../types'

type Props = {
  namespace: string
  filter: string
  refreshKey: number
  onSelect: (s: ServiceItem) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function ServicesView({
  namespace,
  filter,
  refreshKey,
  onSelect,
  onCount,
  onLoading,
}: Props) {
  const context = useRequiredKubeContext()
  const {
    rows: items,
    loading,
    error,
    changedCells,
  } = useWatchedList<ServiceItem>({
    context,
    kind: 'Service',
    namespace: namespace || null,
    rowKey: (r) => `${r.namespace}/${r.name}`,
    refreshKey,
  })

  useReportLoading(loading, onLoading)

  // The context is the one the menu was opened in, so a later cluster switch
  // can't reroute the action to a different cluster.
  const [portForwardTarget, setPortForwardTarget] = useState<{
    service: ServiceItem
    context: string
  } | null>(null)
  const getExtraActions = useCallback(
    (service: ServiceItem, actionContext: string): ContextMenuItem[] => [
      {
        key: 'port-forward',
        label: t('Port forward'),
        icon: Network,
        disabled: service.servicePorts.length === 0,
        hint: service.servicePorts.length === 0 ? t('no TCP ports') : undefined,
        onSelect: () => setPortForwardTarget({ service, context: actionContext }),
      },
    ],
    [],
  )
  const { onRowContextMenu, menu } = useK8sKindRowMenu<ServiceItem>('Service', getExtraActions)

  const filtered = items.filter((p) => {
    if (!filter) return true
    const f = filter.toLowerCase()

    return p.name.toLowerCase().includes(f) || p.namespace.toLowerCase().includes(f)
  })

  useEffect(() => {
    onCount(filtered.length)
  }, [filtered.length, onCount])

  if (error) {
    return (
      <div className="p-8 text-center">
        <div className="text-error text-[13px]">{error}</div>
      </div>
    )
  }

  return (
    <>
      {menu}
      {portForwardTarget && (
        <PortForwardDialog
          open
          context={portForwardTarget.context}
          target={{
            kind: 'Service',
            namespace: portForwardTarget.service.namespace,
            name: portForwardTarget.service.name,
            ports: portForwardTarget.service.servicePorts,
          }}
          onClose={() => setPortForwardTarget(null)}
        />
      )}
      <Table<ServiceItem>
        loading={loading}
        rows={filtered}
        rowKey={(r) => `${r.namespace}/${r.name}`}
        onPrimaryAction={onSelect}
        onRowContextMenu={onRowContextMenu}
        storageKey="services"
        defaultSort={AGE_DESC_SORT}
        changedCells={changedCells}
        columns={[
          namespaceColumn,
          { ...nameColumn, width: 240 },
          {
            key: 'kind',
            header: t('Type'),
            width: 110,
            sortAccessor: (r) => r.kind,
            render: (r) => <span className="text-secondary">{r.kind}</span>,
          },
          {
            key: 'cluster_ip',
            header: t('Cluster IP'),
            width: 130,
            sortAccessor: (r) => r.cluster_ip ?? '',
            render: (r) => (
              <span className="text-secondary font-mono text-[12px]">{r.cluster_ip || '-'}</span>
            ),
          },
          {
            key: 'external_ips',
            header: t('External IPs'),
            width: 160,
            sortAccessor: (r) => r.external_ips.join(','),
            render: (r) => (
              <span className="text-secondary font-mono text-[12px]">
                {r.external_ips.join(', ') || '-'}
              </span>
            ),
          },
          {
            key: 'ports',
            header: t('Ports'),
            width: 200,
            sortAccessor: (r) => r.ports.join(','),
            render: (r) => (
              <span className="text-secondary font-mono text-[12px]">
                {r.ports.join(', ') || '-'}
              </span>
            ),
          },
          ageColumn,
        ]}
      />
    </>
  )
}
