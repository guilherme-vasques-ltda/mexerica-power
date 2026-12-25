import { useEffect, useMemo } from 'react'

import { ReplicaCount } from '../components/K8sHealth'
import { Table } from '../components/Table'
import { useReportLoading } from '../components/useReportLoading'
import { useRequiredKubeContext } from '../hooks/useKubeContext'
import { useWatchedList } from '../hooks/useWatchedList'
import { t } from '../i18n'
import { makeFilterMatcher } from '../lib/filterQuery'
import { useK8sKindRowMenu } from '../lib/k8sResourceActions'
import { AGE_DESC_SORT } from '../lib/tableSort'
import { replicaSetPhase } from '../lib/workloadStatus'

import { ageColumn, cpuColumn, memoryColumn, nameColumn, namespaceColumn } from './k8sColumns'

import type { ReplicaSetItem } from '../types'

type Props = {
  namespace: string
  filter: string
  refreshKey: number
  onSelect: (r: ReplicaSetItem) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function ReplicaSetsView({
  namespace,
  filter,
  refreshKey,
  onSelect,
  onCount,
  onLoading,
}: Props) {
  const context = useRequiredKubeContext()
  const { rows, loading, error, changedCells } = useWatchedList<ReplicaSetItem>({
    context,
    kind: 'ReplicaSet',
    namespace: namespace || null,
    rowKey: (r) => `${r.namespace}/${r.name}`,
    refreshKey,
  })

  useReportLoading(loading, onLoading)

  const matcher = useMemo(
    () =>
      makeFilterMatcher<ReplicaSetItem>(filter, (r) => ({
        text: [r.name, r.namespace],
        fields: { status: replicaSetPhase(r), ns: r.namespace, namespace: r.namespace },
      })),
    [filter],
  )
  const filtered = rows.filter(matcher)

  useEffect(() => {
    onCount(filtered.length)
  }, [filtered.length, onCount])

  const { onRowContextMenu, menu } = useK8sKindRowMenu<ReplicaSetItem>('ReplicaSet')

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
      <Table<ReplicaSetItem>
        loading={loading}
        rows={filtered}
        rowKey={(r) => `${r.namespace}/${r.name}`}
        onPrimaryAction={onSelect}
        onRowContextMenu={onRowContextMenu}
        storageKey="replicasets"
        defaultSort={AGE_DESC_SORT}
        changedCells={changedCells}
        columns={[
          namespaceColumn,
          nameColumn,
          {
            key: 'desired',
            header: t('Desired'),
            width: 90,
            sortAccessor: (r) => r.desired,
            render: (r) => r.desired,
          },
          {
            key: 'current',
            header: t('Current'),
            width: 90,
            sortAccessor: (r) => r.current,
            render: (r) => <ReplicaCount value={r.current} desired={r.desired} />,
          },
          {
            key: 'ready',
            header: t('Ready'),
            width: 90,
            sortAccessor: (r) => r.ready,
            render: (r) => <ReplicaCount value={r.ready} desired={r.desired} />,
          },
          cpuColumn,
          memoryColumn,
          ageColumn,
        ]}
      />
    </>
  )
}
