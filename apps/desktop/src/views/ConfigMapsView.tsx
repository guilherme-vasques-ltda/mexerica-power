import { Braces, FileKey2, Lock, Rows3 } from 'lucide-react'
import { useEffect } from 'react'

import { Table } from '../components/Table'
import { useReportLoading } from '../components/useReportLoading'
import { useRequiredKubeContext } from '../hooks/useKubeContext'
import { useWatchedList } from '../hooks/useWatchedList'
import { t } from '../i18n'
import { useK8sKindRowMenu } from '../lib/k8sResourceActions'
import { AGE_DESC_SORT } from '../lib/tableSort'

import { KeyChips, ResourceSummary } from './configResourceParts'
import { ageColumn, nameColumn, namespaceColumn } from './k8sColumns'

import type { ConfigMapItem } from '../types'

type Props = {
  namespace: string
  filter: string
  refreshKey: number
  onSelect: (c: ConfigMapItem) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function ConfigMapsView({
  namespace,
  filter,
  refreshKey,
  onSelect,
  onCount,
  onLoading,
}: Props) {
  const context = useRequiredKubeContext()
  const { rows, loading, error, changedCells } = useWatchedList<ConfigMapItem>({
    context,
    kind: 'ConfigMap',
    namespace: namespace || null,
    rowKey: (r) => `${r.namespace}/${r.name}`,
    refreshKey,
  })

  useReportLoading(loading, onLoading)

  const filtered = rows.filter((r) => {
    if (!filter) return true
    const f = filter.toLowerCase()

    return (
      r.name.toLowerCase().includes(f) ||
      r.namespace.toLowerCase().includes(f) ||
      (r.keyNames ?? []).some((key) => key.toLowerCase().includes(f)) ||
      (r.immutable ? 'immutable' : 'mutable').includes(f)
    )
  })
  const namespaceCount = new Set(filtered.map((r) => r.namespace)).size
  const totalKeys = filtered.reduce((sum, r) => sum + r.keys, 0)
  const immutableCount = filtered.filter((r) => r.immutable).length

  useEffect(() => {
    onCount(filtered.length)
  }, [filtered.length, onCount])

  const { onRowContextMenu, menu } = useK8sKindRowMenu<ConfigMapItem>('ConfigMap')

  if (error) {
    return (
      <div className="p-8 text-center">
        <div className="text-error text-[13px]">{error}</div>
      </div>
    )
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      {menu}
      <ResourceSummary
        items={[
          { label: 'ConfigMaps', value: filtered.length, icon: Rows3 },
          { label: t('Keys'), value: totalKeys, icon: FileKey2 },
          { label: t('Namespaces'), value: namespaceCount, icon: Braces },
          { label: t('Immutable'), value: immutableCount, icon: Lock },
        ]}
      />
      <Table<ConfigMapItem>
        loading={loading}
        rows={filtered}
        rowKey={(r) => `${r.namespace}/${r.name}`}
        onPrimaryAction={onSelect}
        onRowContextMenu={onRowContextMenu}
        storageKey="configmaps"
        defaultSort={AGE_DESC_SORT}
        changedCells={changedCells}
        empty={filter ? t('No ConfigMaps match "{filter}"', { filter }) : t('No ConfigMaps found')}
        columns={[
          { ...namespaceColumn, width: 150 },
          nameColumn,
          {
            key: 'keyNames',
            header: t('Key names'),
            width: 360,
            sortAccessor: (r) => r.keys,
            render: (r) => <KeyChips keys={r.keyNames ?? []} count={r.keys} />,
          },
          {
            key: 'immutable',
            header: t('Mode'),
            width: 110,
            sortAccessor: (r) => r.immutable,
            render: (r) =>
              r.immutable ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-status-warning">
                  <Lock className="w-3 h-3" strokeWidth={2} />
                  {t('Immutable')}
                </span>
              ) : (
                <span className="text-tertiary">{t('Mutable')}</span>
              ),
          },
          ageColumn,
        ]}
      />
    </div>
  )
}
