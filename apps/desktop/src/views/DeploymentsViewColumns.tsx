import { ReadyCount, ReplicaCount } from '../components/K8sHealth'
import { t } from '../i18n'

import { ageColumn, cpuColumn, memoryColumn, nameColumn, namespaceColumn } from './k8sColumns'

import type { Column } from '../components/Table'
import type { DeploymentItem } from '../types'

export const deploymentColumns: Column<DeploymentItem>[] = [
  namespaceColumn,
  nameColumn,
  {
    key: 'ready',
    header: t('Ready'),
    width: 100,
    sortAccessor: (r) => parseInt(r.ready.split('/')[0] ?? '0', 10),
    render: (r) => <ReadyCount value={r.ready} />,
  },
  {
    key: 'up_to_date',
    header: t('Up-to-date'),
    width: 110,
    sortAccessor: (r) => r.up_to_date,
    render: (r) => <ReplicaCount value={r.up_to_date} desired={Number(r.ready.split('/')[1])} />,
  },
  {
    key: 'available',
    header: t('Available'),
    width: 110,
    sortAccessor: (r) => r.available,
    render: (r) => <ReplicaCount value={r.available} desired={Number(r.ready.split('/')[1])} />,
  },
  cpuColumn,
  memoryColumn,
  ageColumn,
]
