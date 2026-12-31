// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Workflow as WorkflowIcon, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../api'
import { DiagramCanvas } from '../architecture/Canvas'
import { mapWriteMode } from '../architecture/mapProtocol'
import { ContextMenu } from '../components/ContextMenu'
import { Table } from '../components/Table'
import { toast } from '../components/ui/toast'
import { UiIcon } from '../components/ui/ui-icon'
import { useTeamRole } from '../hooks/useTeamRole'
import { useToolbarPrimaryAction } from '../hooks/useToolbarPrimaryAction'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { architectureDiagramsQuery } from '../lib/query/team'
import { WEB_BASE_URL } from '../lib/webBaseUrl'
import { useRowLinkActions } from '../lib/workspaceRowLink'

import { useResetOnKey } from './useResetOnKey'
import { useVisualProjects } from './useVisualProjects'
import { LinkedStepDialog } from './VisualLinks'
import { mapStart } from './visualExamples'
import { VisualStart } from './VisualStart'

import type { Diagram, DiagramSummary } from '../architecture/schema'
import type { Column } from '../components/Table'

type Props = {
  teamId: string
  refreshKey: number
  filter?: string
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  focus?: { view: string; step: string }
  openDiagramId?: string | null
  onOpenDiagram?: (id: string, name: string) => void
  onCloseDiagram?: () => void
  onRenameDiagram?: (name: string) => void
  onOpenUrl?: (url: string) => void
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean; draftTask?: boolean }) => void
}

export function ArchitectureView({
  teamId,
  refreshKey,
  filter = '',
  onCount,
  onLoading,
  focus,
  openDiagramId = null,
  onOpenDiagram,
  onCloseDiagram,
  onRenameDiagram,
  onOpenUrl,
  onOpenAgentChat,
}: Props) {
  const [loaded, setLoaded] = useState<Diagram | null>(null)
  const [creating, setCreating] = useState(false)
  const [menu, setMenu] = useState<{ row: DiagramSummary; x: number; y: number } | null>(null)
  const client = useQueryClient()
  const listQuery = architectureDiagramsQuery(teamId)
  const {
    data,
    error,
    isFetching: listLoading,
    refetch,
  } = useQuery({
    ...listQuery,
    enabled: !openDiagramId,
  })
  const diagrams = data?.diagrams ?? []
  const canWrite =
    !listLoading && !error && data !== undefined && mapWriteMode(data) !== 'read-only'
  const { isActive } = useWorkspaceTab()
  const project = useVisualProjects({ teamId, path: 'architecture' })
  const links = useRowLinkActions<DiagramSummary>(
    (row) => `/teams/${teamId}/architecture/${row.id}`,
  )
  const role = useTeamRole(teamId)
  // The backend refuses a Viewer's create, rename and delete.
  const canEdit = role !== undefined && role !== 'VIEWER'

  async function createDiagram(example = false, copy?: Diagram) {
    if (!copy && !canWrite) return
    setCreating(true)
    try {
      const dg = await api.archCreateDiagram(
        teamId,
        copy
          ? `${copy.name.slice(0, 83)} · ${t('Copy')}`
          : example
            ? t('Order flow')
            : t('New diagram'),
        copy ? { nodes: copy.nodes, views: copy.views } : mapStart(example),
      )

      onOpenDiagram?.(dg.id, dg.name)
    } catch (e) {
      toast.apiError(t('Failed to create diagram'), e)
    } finally {
      setCreating(false)
    }
  }

  useToolbarPrimaryAction(
    canEdit && isActive && !openDiagramId && canWrite ? t('New diagram') : null,
    () => void createDiagram(),
    creating,
  )

  useEffect(() => {
    if (!openDiagramId && refreshKey > 0) void refetch()
  }, [openDiagramId, refreshKey, refetch])
  useEffect(() => {
    onLoading?.(listLoading)
  }, [listLoading, onLoading])
  useEffect(() => {
    if (data) onCount?.(data.diagrams.length)
  }, [data, onCount])
  useEffect(() => {
    if (error) toast.apiError(t('Failed to load diagrams'), error)
  }, [error])

  // A diagram id is only unique within a team — drop any cached diagram when the
  // team changes so the id check below can't render another team's data.
  useResetOnKey(teamId, () => setLoaded(null))
  // Drop it again when the drill-down closes.
  useResetOnKey(String(openDiagramId), () => {
    if (!openDiagramId) setLoaded(null)
  })

  // Fetch the full diagram when one is opened (unless we already hold it).
  useEffect(() => {
    if (!openDiagramId) return
    if (loaded?.id === openDiagramId) return
    let cancelled = false

    api
      .archGetDiagram(teamId, openDiagramId)
      .then((d) => {
        if (!cancelled) setLoaded(d)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        toast.apiError(t('Failed to open diagram'), e)
        onCloseDiagram?.()
      })

    return () => {
      cancelled = true
    }
  }, [teamId, openDiagramId, loaded?.id, onCloseDiagram])

  const remove = useCallback(
    async (id: string) => {
      if (!canWrite) return
      try {
        await api.archDeleteDiagram(teamId, id)
        client.setQueryData(architectureDiagramsQuery(teamId).queryKey, (list) =>
          list ? { ...list, diagrams: list.diagrams.filter((d) => d.id !== id) } : list,
        )
      } catch (e) {
        toast.apiError(t('Failed to delete diagram'), e)
        void refetch()
      }
    },
    [teamId, client, refetch, canWrite],
  )

  if (openDiagramId) {
    if (loaded?.id !== openDiagramId) {
      return <div className="px-6 py-6 text-[13px] text-tertiary">{t('Loading…')}</div>
    }

    return (
      <>
        {focus && isActive && (
          <LinkedStepDialog
            close={() => onOpenDiagram?.(loaded.id, loaded.name)}
            map={loaded}
            focus={focus}
          />
        )}
        <DiagramCanvas
          task={onOpenAgentChat}
          key={loaded.id}
          onAsk={
            onOpenAgentChat
              ? (request, send) =>
                  onOpenAgentChat(
                    `${request}\n${WEB_BASE_URL}/teams/${teamId}/architecture/${loaded.id}`,
                    { send },
                  )
              : undefined
          }
          onCopy={creating ? undefined : (copy) => void createDiagram(false, copy)}
          teamId={teamId}
          initial={loaded}
          onRename={(name) => onRenameDiagram?.(name)}
          onOpenUrl={onOpenUrl}
        />
      </>
    )
  }

  const visible = filter
    ? diagrams.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase()))
    : diagrams

  const columns: Column<DiagramSummary>[] = [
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

  return (
    <>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...links(menu.row),
            ...(canEdit && canWrite
              ? [
                  {
                    key: 'delete',
                    label: t('Delete diagram'),
                    icon: Trash2,
                    destructive: true,
                    confirm: t('Delete "{name}"? This is irreversible.', { name: menu.row.name }),
                    onSelect: () => void remove(menu.row.id),
                  },
                ]
              : []),
          ]}
        />
      )}
      {canEdit && canWrite && (
        <VisualStart
          map
          empty={diagrams.length === 0}
          busy={creating}
          create={(example) => void createDiagram(example)}
          ask={onOpenAgentChat}
        />
      )}
      {role === 'VIEWER' && !listLoading && diagrams.length === 0 && (
        <p className="p-4 text-sm text-tertiary">
          {t('Architecture diagrams map how your systems connect.')}
        </p>
      )}
      {!listLoading && data && !error && !canWrite && (
        <p role="status" className="p-4 text-sm text-tertiary">
          {t('Update the server to edit maps. Maps are read-only.')}
        </p>
      )}
      {diagrams.length > 0 && project.filter}
      {(diagrams.length > 0 || listLoading) && (
        <Table<DiagramSummary>
          columns={columns}
          rows={visible.filter(project.includes)}
          rowKey={(d) => d.id}
          onPrimaryAction={(d) => onOpenDiagram?.(d.id, d.name)}
          onRowContextMenu={(row, e) => setMenu({ row, x: e.clientX, y: e.clientY })}
          storageKey="architecture-diagrams"
          defaultSort={{ key: 'updated', dir: 'desc' }}
          loading={listLoading}
          empty={t('No diagrams match the current search.')}
        />
      )}
    </>
  )
}
