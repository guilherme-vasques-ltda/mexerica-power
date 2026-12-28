import { PodStatus, ReadyCount } from '../components/K8sHealth'
import { t } from '../i18n'

import { ageColumn, cpuColumn, memoryColumn, nameColumn, namespaceColumn } from './k8sColumns'

import type { Column } from '../components/Table'
import type { PodItem } from '../types'

export const podColumns: Column<PodItem>[] = [
  namespaceColumn,
  nameColumn,
  {
    key: 'ready',
    header: t('Ready'),
    width: 80,
    sortAccessor: (r) => parseInt(r.ready.split('/')[0] ?? '0', 10),
    render: (r) => <ReadyCount value={r.ready} status={r.status} />,
  },
  {
    key: 'status',
    header: t('Status'),
    width: 130,
    sortAccessor: (r) => r.status,
    render: (r) => <PodStatus status={r.status} ready={r.ready} />,
  },
  {
    key: 'restarts',
    header: t('Restarts'),
    width: 90,
    sortAccessor: (r) => r.restarts,
    render: (r) => <span className={r.restarts > 0 ? 'text-warning' : ''}>{r.restarts}</span>,
  },
  { ...cpuColumn, width: 150 },
  { ...memoryColumn, width: 160 },
  {
    key: 'node',
    header: t('Node'),
    width: 220,
    sortAccessor: (r) => r.node ?? '',
    render: (r) => <span className="text-secondary text-[12px]">{r.node || '-'}</span>,
  },
  ageColumn,
]

export function bulkRestartText(n: number): string {
  return n === 1
    ? t(
        'Restart {n} pod? Pods managed by a controller are recreated; standalone pods are deleted.',
        { n },
      )
    : t(
        'Restart {n} pods? Pods managed by a controller are recreated; standalone pods are deleted.',
        { n },
      )
}

export function bulkDeleteText(n: number): string {
  return n === 1
    ? t('Delete {n} pod? This is irreversible.', { n })
    : t('Delete {n} pods? This is irreversible.', { n })
}
