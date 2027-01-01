import { Workflow as WorkflowIcon } from 'lucide-react'

import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'

import type { DiagramSummary } from '../../architecture/schema'
import type { Column } from '../../components/Table'

export function buildDiagramColumns(): Column<DiagramSummary>[] {
  return [
    {
      key: 'name',
      header: t('Name'),
      sortAccessor: (d) => d.name.toLowerCase(),
      render: (d) => (
        <span className="inline-flex items-center gap-2 text-main">
          <UiIcon size={14} icon={WorkflowIcon} className="w-3.5 h-3.5 text-tertiary" />
          <span className="truncate">{d.name}</span>
        </span>
      ),
    },
    {
      key: 'nodes',
      header: t('Steps'),
      width: 110,
      sortAccessor: (d) => d.nodeCount,
      render: (d) => <span className="text-tertiary font-mono text-[12px]">{d.nodeCount}</span>,
    },
    {
      key: 'views',
      header: t('Views'),
      width: 110,
      sortAccessor: (d) => d.viewCount,
      render: (d) => <span className="text-tertiary font-mono text-[12px]">{d.viewCount}</span>,
    },
    {
      key: 'updated',
      header: t('Updated'),
      width: 160,
      sortAccessor: (d) => d.updatedAt,
      render: (d) => (
        <span className="text-tertiary font-mono text-[12px]">
          {new Date(d.updatedAt).toLocaleDateString()}
        </span>
      ),
    },
  ]
}
