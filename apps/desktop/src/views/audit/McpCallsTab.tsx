import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useMemo } from 'react'

import { Age } from '../../components/Age'
import { Table } from '../../components/Table'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { useTabPollMs } from '../../lib/query/tabQuery'
import { readableToolName, EXTERNAL_TOOL_NAME } from '../../../shared/mexerica/mcp-call-audit'

import { LoadMore } from './AuditListChrome'
import { rangeFrom } from './shared'

import type { Range } from './shared'
import type {
  McpCallRow,
  McpCallsIpcResponse,
  McpCallsPage,
  McpCallsSummary,
} from '../../../shared/mexerica/mcp-call-audit'

const ERROR_LABEL: Record<string, () => string> = {
  timeout: () => t('Timed out'),
  cancelled: () => t('Cancelled'),
  blocked: () => t('Blocked address'),
  policy: () => t('Refused by policy'),
  redirect: () => t('Redirect refused'),
  unreachable: () => t('Unreachable'),
  'http-client': () => t('Client error'),
  'http-server': () => t('Server error'),
  'rpc-invalid': () => t('Invalid request'),
  'rpc-method': () => t('Unknown method'),
  'rpc-params': () => t('Invalid parameters'),
  'rpc-internal': () => t('Internal error'),
  'rpc-other': () => t('Other error'),
  'tool-reported': () => t('Reported by the tool'),
  unreadable: () => t('Unreadable reply'),
  internal: () => t('Internal error'),
}

const STATUS_LABEL = {
  ok: () => t('OK'),
  'tool-error': () => t('Tool error'),
  failed: () => t('Failed'),
}

const toolLabel = (raw: string) =>
  raw === EXTERNAL_TOOL_NAME ? t('External tool') : readableToolName(raw)
const serverName = (label: string | null) => label ?? t('External server')

function unwrap<T>(response: McpCallsIpcResponse<T>): T {
  if (!response.ok) throw new Error(response.message)

  return response.value
}

function formatDuration(ms: number | undefined): string {
  if (ms === undefined) return '—'

  return ms >= 1000
    ? t('{count} s', { count: (ms / 1000).toFixed(1) })
    : t('{count} ms', { count: ms })
}

function formatSize(count: number | undefined, bytes: number | undefined): string {
  if (count === undefined && bytes === undefined) return '—'
  const size =
    bytes === undefined
      ? ''
      : bytes >= 1024
        ? t('{count} KB', { count: (bytes / 1024).toFixed(1) })
        : t('{count} B', { count: bytes })

  return [count === undefined ? '' : String(count), size].filter(Boolean).join(' · ')
}

export function McpCallsTab({
  teamId,
  range,
  serverId,
  failuresOnly,
  needle,
  onServers,
  onCount,
}: {
  teamId: string
  range: Range
  serverId: string
  failuresOnly: boolean
  needle: string
  onServers: (servers: { id: string; label: string }[]) => void
  onCount?: (n: number) => void
}) {
  const pollMs = useTabPollMs()
  const filters = ['mcp', range, failuresOnly, serverId] as const
  const pages = useInfiniteQuery({
    queryKey: queryKeys.audit(teamId, ...filters),
    queryFn: async ({ pageParam }) =>
      unwrap<McpCallsPage>(
        await window.api.mexericaMcpCalls(teamId, {
          serverId: serverId || undefined,
          failuresOnly: failuresOnly || undefined,
          since: rangeFrom(range),
          afterId: pageParam,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) > 1 ? false : pollMs),
  })
  const summary = useQuery({
    queryKey: queryKeys.audit(teamId, 'mcp-summary', range),
    queryFn: async () =>
      unwrap<McpCallsSummary>(await window.api.mexericaMcpCallsSummary(teamId, rangeFrom(range))),
    refetchInterval: pollMs,
  })
  const all = useMemo(() => pages.data?.pages.flatMap((page) => page.calls) ?? [], [pages.data])
  const rows = useMemo(
    () =>
      needle
        ? all.filter((row) =>
            `${toolLabel(row.toolName)} ${serverName(row.serverLabel)}`
              .toLowerCase()
              .includes(needle),
          )
        : all,
    [all, needle],
  )

  useEffect(() => {
    const seen = new Map(all.map((row) => [row.serverId, serverName(row.serverLabel)]))

    onServers([...seen].map(([id, label]) => ({ id, label })))
  }, [all, onServers])
  useEffect(() => onCount?.(rows.length), [rows.length, onCount])
  useEffect(() => {
    if (pages.error && !pages.data) toast.apiError(t('Failed to load MCP calls'), pages.error)
  }, [pages.error, pages.data])

  const stats = summary.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {stats && (
        <div
          className="flex flex-shrink-0 items-center gap-4 border-b border-line-control/60 px-6 py-2 text-[12px] text-secondary"
          data-testid="mcp-calls-summary"
        >
          <span>{t('{count} calls', { count: stats.total })}</span>
          <span className={clsx(stats.failed > 0 && 'text-status-danger')}>
            {t('{count} failed', { count: stats.failed })}
          </span>
          {stats.avgDurationMs !== null && (
            <span>
              {t('Average {duration}', { duration: formatDuration(stats.avgDurationMs) })}
            </span>
          )}
        </div>
      )}
      <Table<McpCallRow>
        loading={pages.isPending}
        rows={rows}
        rowKey={(row) => row.id}
        storageKey="team-audit-mcp-calls"
        empty={
          <div className="flex flex-col items-center gap-1.5 py-14 text-center">
            <div className="text-[13px] text-secondary">{t('No MCP calls in this window.')}</div>
            <div className="max-w-[420px] text-[11.5px] leading-4 text-tertiary">
              {t('Calls to MCP tools appear here with their size and status, never their content.')}
            </div>
          </div>
        }
        columns={[
          {
            key: 'tool',
            header: t('Tool'),
            width: 260,
            sortAccessor: (row) => toolLabel(row.toolName),
            render: (row) => (
              <span className="block truncate text-main">{toolLabel(row.toolName)}</span>
            ),
          },
          {
            key: 'server',
            header: t('Server'),
            width: 180,
            sortAccessor: (row) => serverName(row.serverLabel),
            render: (row) => (
              <span className="block truncate text-secondary">{serverName(row.serverLabel)}</span>
            ),
          },
          {
            key: 'status',
            header: t('Status'),
            width: 190,
            sortAccessor: (row) => row.status,
            render: (row) => (
              <span
                className={clsx(
                  'text-[12px]',
                  row.status === 'ok' ? 'text-status-success' : 'text-status-danger',
                )}
              >
                {STATUS_LABEL[row.status]()}
                {row.errorClass
                  ? ` · ${(ERROR_LABEL[row.errorClass] ?? ERROR_LABEL.internal!)()}`
                  : ''}
              </span>
            ),
          },
          {
            key: 'duration',
            header: t('Duration'),
            width: 90,
            sortAccessor: (row) => row.durationMs ?? -1,
            render: (row) => (
              <span className="font-mono text-[12px] text-tertiary">
                {formatDuration(row.durationMs)}
              </span>
            ),
          },
          {
            key: 'arguments',
            header: t('Arguments'),
            width: 110,
            render: (row) => (
              <span className="font-mono text-[12px] text-tertiary">
                {formatSize(row.argCount, row.argBytes)}
              </span>
            ),
          },
          {
            key: 'result',
            header: t('Result'),
            width: 110,
            render: (row) => (
              <span className="font-mono text-[12px] text-tertiary">
                {formatSize(row.resultCount, row.resultBytes)}
              </span>
            ),
          },
          {
            key: 'started',
            header: t('Started'),
            width: 110,
            sortAccessor: (row) => row.startedAt,
            render: (row) => (
              <span className="font-mono text-[12px] text-tertiary">
                <Age value={row.startedAt} />
              </span>
            ),
          },
        ]}
      />
      <LoadMore
        visible={pages.hasNextPage}
        loading={pages.isFetchingNextPage}
        onClick={() => void pages.fetchNextPage()}
      />
    </div>
  )
}
