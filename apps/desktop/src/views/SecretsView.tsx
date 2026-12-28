import { FileKey2, KeyRound, Rows3, Shield } from 'lucide-react'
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

import type { SecretItem } from '../types'

type Props = {
  namespace: string
  filter: string
  refreshKey: number
  onSelect: (s: SecretItem) => void
  onCount: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function SecretsView({
  namespace,
  filter,
  refreshKey,
  onSelect,
  onCount,
  onLoading,
}: Props) {
  const context = useRequiredKubeContext()
  const { rows, loading, error, changedCells } = useWatchedList<SecretItem>({
    context,
    kind: 'Secret',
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
      r.type.toLowerCase().includes(f) ||
      (r.keyNames ?? []).some((key) => key.toLowerCase().includes(f))
    )
  })
  const namespaceCount = new Set(filtered.map((r) => r.namespace)).size
  const totalKeys = filtered.reduce((sum, r) => sum + r.keys, 0)
  const typeCount = new Set(filtered.map((r) => r.type)).size

  useEffect(() => {
    onCount(filtered.length)
  }, [filtered.length, onCount])

  const { onRowContextMenu, menu } = useK8sKindRowMenu<SecretItem>('Secret')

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
          { label: 'Secrets', value: filtered.length, icon: Shield },
          { label: t('Keys'), value: totalKeys, icon: FileKey2 },
          { label: t('Types'), value: typeCount, icon: KeyRound },
          { label: t('Namespaces'), value: namespaceCount, icon: Rows3 },
        ]}
      />
      <Table<SecretItem>
        loading={loading}
        rows={filtered}
        rowKey={(r) => `${r.namespace}/${r.name}`}
        onPrimaryAction={onSelect}
        onRowContextMenu={onRowContextMenu}
        storageKey="secrets"
        defaultSort={AGE_DESC_SORT}
        changedCells={changedCells}
        empty={filter ? t('No Secrets match "{filter}"', { filter }) : t('No Secrets found')}
        columns={[
          { ...namespaceColumn, width: 150 },
          { ...nameColumn, width: 260 },
          {
            key: 'type',
            header: t('Type'),
            width: 230,
            sortAccessor: (r) => r.type,
            render: (r) => <SecretType type={r.type} />,
          },
          {
            key: 'keyNames',
            header: t('Key names'),
            width: 320,
            sortAccessor: (r) => r.keys,
            render: (r) => <KeyChips keys={r.keyNames ?? []} count={r.keys} />,
          },
          ageColumn,
        ]}
      />
    </div>
  )
}

function SecretType({ type }: { type: string }) {
  const label = type.startsWith('kubernetes.io/') ? type.replace('kubernetes.io/', '') : type

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-action-primary" />
      <span className="truncate font-mono text-[12px] text-secondary" title={type}>
        {label}
      </span>
    </span>
  )
}
