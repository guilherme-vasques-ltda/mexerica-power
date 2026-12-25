import { useEffect, useMemo } from 'react'

import { K8sStatus as StatusBadge } from '../components/K8sHealth'
import { Table } from '../components/Table'
import { useReportLoading } from '../components/useReportLoading'
import { useRequiredKubeContext } from '../hooks/useKubeContext'
import { useWatchedList } from '../hooks/useWatchedList'
import { t } from '../i18n'
import { makeFilterMatcher } from '../lib/filterQuery'
import { useK8sKindRowMenu } from '../lib/k8sResourceActions'
import { AGE_DESC_SORT } from '../lib/tableSort'
import { jobPhase } from '../lib/workloadStatus'

import { ageColumn, cpuColumn, memoryColumn, nameColumn, namespaceColumn } from './k8sColumns'

import type { JobItem } from '../types'

type Props = {
  namespace: string
  filter: string
  refreshKey: number
  onSelect: (j: JobItem) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function JobsView({ namespace, filter, refreshKey, onSelect, onCount, onLoading }: Props) {
  const context = useRequiredKubeContext()
  const { rows, loading, error, changedCells } = useWatchedList<JobItem>({
    context,
    kind: 'Job',
    namespace: namespace || null,
    rowKey: (r) => `${r.namespace}/${r.name}`,
    refreshKey,
  })

  useReportLoading(loading, onLoading)

  const matcher = useMemo(
    () =>
      makeFilterMatcher<JobItem>(filter, (r) => ({
        text: [r.name, r.namespace, r.status],
        fields: { status: [jobPhase(r), r.status], ns: r.namespace, namespace: r.namespace },
      })),
    [filter],
  )
  const filtered = rows.filter(matcher)

  useEffect(() => {
    onCount(filtered.length)
  }, [filtered.length, onCount])

  const { onRowContextMenu, menu } = useK8sKindRowMenu<JobItem>('Job')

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
      <Table<JobItem>
        loading={loading}
        rows={filtered}
        rowKey={(r) => `${r.namespace}/${r.name}`}
        onPrimaryAction={onSelect}
        onRowContextMenu={onRowContextMenu}
        storageKey="jobs"
        defaultSort={AGE_DESC_SORT}
        changedCells={changedCells}
        columns={[
          namespaceColumn,
          nameColumn,
          {
            key: 'completions',
            header: t('Completions'),
            width: 120,
            sortAccessor: (r) => r.completions,
            render: (r) => <span className="text-secondary">{r.completions}</span>,
          },
          {
            key: 'status',
            header: t('Status'),
            width: 130,
            sortAccessor: (r) => r.status,
            render: (r) => <StatusBadge status={r.status} />,
          },
          {
            key: 'duration',
            header: t('Duration'),
            width: 110,
            sortAccessor: (r) => r.duration ?? '',
            render: (r) => <span className="text-tertiary">{r.duration ?? '-'}</span>,
          },
          cpuColumn,
          memoryColumn,
          ageColumn,
        ]}
      />
    </>
  )
}
