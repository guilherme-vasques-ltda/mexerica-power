import { Age } from '../components/Age'
import { UsageBar } from '../components/UsageBar'
import { t } from '../i18n'
import { formatCpu, formatMemory } from '../utils'

import type { Column } from '../components/Table'

type CpuUsage = Record<'cpu' | 'cpu_request' | 'cpu_limit', number | null>
type MemoryUsage = Record<'memory' | 'memory_request' | 'memory_limit', number | null>

// Columns every Kubernetes list shares. Spread one to change its width.
export const namespaceColumn: Column<{ namespace: string }> = {
  key: 'namespace',
  header: t('Namespace'),
  width: 160,
  sortAccessor: (r) => r.namespace,
  render: (r) => <span className="text-secondary">{r.namespace}</span>,
}

export const nameColumn: Column<{ name: string }> = {
  key: 'name',
  header: t('Name'),
  width: 280,
  sortAccessor: (r) => r.name,
  render: (r) => <span className="text-primary">{r.name}</span>,
}

export const cpuColumn: Column<CpuUsage> = {
  key: 'cpu',
  header: t('CPU'),
  width: 170,
  sortAccessor: (r) => r.cpu,
  render: (r) => (
    <UsageBar used={r.cpu} requested={r.cpu_request} capacity={r.cpu_limit} format={formatCpu} />
  ),
}

export const memoryColumn: Column<MemoryUsage> = {
  key: 'memory',
  header: t('Memory'),
  width: 180,
  sortAccessor: (r) => r.memory,
  render: (r) => (
    <UsageBar
      resource="memory"
      used={r.memory}
      requested={r.memory_request}
      capacity={r.memory_limit}
      format={formatMemory}
    />
  ),
}

export const ageColumn: Column<{ age: string | null }> = {
  key: 'age',
  header: t('Age'),
  width: 100,
  sortAccessor: (r) => r.age ?? '',
  render: (r) => (
    <span className="text-tertiary">
      <Age value={r.age} />
    </span>
  ),
}
