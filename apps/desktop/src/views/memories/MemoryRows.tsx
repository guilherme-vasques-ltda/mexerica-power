// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertCircle, Brain } from 'lucide-react'

import { EmptyState } from '../../components/EmptyState'
import { Table } from '../../components/Table'
import { t } from '../../i18n'

import { buildMemoryColumns } from './memoryColumns'

import type { useMemoriesList } from './useMemoriesList'
import type { AgentMemoryItem, AgentMemoryScope, AgentMemoryScore } from '../../api'
import type { Freshness } from '../../mexerica/memory-center/ReviewBar'

function emptyMessage(filter: string, hasMore: boolean, freshness: Freshness | null) {
  if (!filter && freshness) return t('Nothing to check here.')
  if (!filter) return t('No removed memories yet — memories you remove can be restored from here.')
  if (hasMore)
    return t(
      'No memories match the current filter — only the memories loaded so far were searched; use "Load more" below to pull in the rest.',
    )

  return t('No memories match the current filter.')
}

export function MemoryRows({
  list,
  openMemory,
  scope,
  rows,
  scores,
  filter,
  selectable,
  onOpenAgentChat,
}: {
  list: ReturnType<typeof useMemoriesList>
  openMemory: (memory: AgentMemoryItem) => Promise<void>
  scope: AgentMemoryScope
  rows: AgentMemoryItem[]
  scores: Record<string, AgentMemoryScore>
  filter: string
  selectable: boolean
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
}) {
  const { freshness, checkedIds, setCheckedIds } = list
  const { state, stateFilter, selectedId, reload, loadMore, loadingMore, setMenu } = list
  const hasMore = state.kind === 'ready' && state.hasMore

  if (state.kind === 'error')
    return (
      <div className="px-6 py-8 flex items-center gap-2 text-[12px] text-status-danger">
        <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.8} />
        <span>{t('Could not load this section.')}</span>
        <button type="button" className="underline" onClick={() => void reload()}>
          {t('Retry')}
        </button>
      </div>
    )
  if (state.kind === 'ready' && !state.enabled)
    return (
      <EmptyState
        icon={Brain}
        title={t('Memories')}
        description={t(
          'Saved memories are unavailable in this scope. You can still open the other tabs.',
        )}
      />
    )
  if (state.kind === 'ready' && !rows.length && !filter && stateFilter === 'live' && !freshness)
    return (
      <EmptyState
        icon={Brain}
        title={t('Memories')}
        description={t(
          'Memories are facts Nuphos saves about your team and its work as you work together. Chat with your Bots and tasks and useful context accumulates here.',
        )}
        agentAction={{
          label: t('Teach Nuphos something'),
          prompt: t(
            'I want to teach you something about our team or systems so you remember it — ask me what to remember.',
          ),
        }}
        onOpenAgentChat={onOpenAgentChat}
      />
    )

  return (
    <>
      <Table<AgentMemoryItem>
        loading={state.kind === 'loading'}
        rows={rows}
        rowKey={(r) => r.id}
        selectedKey={selectedId}
        selectable={selectable}
        selectedKeys={checkedIds}
        onSelectedKeysChange={setCheckedIds}
        onPrimaryAction={(r) => void openMemory(r)}
        onRowContextMenu={(r, e) => setMenu({ memory: r, x: e.clientX, y: e.clientY })}
        storageKey={`agent-memories-${scope}`}
        empty={emptyMessage(filter, hasMore, freshness)}
        columns={buildMemoryColumns(stateFilter, scores)}
      />
      {hasMore && (
        <div className="px-6 py-3 border-t border-line-control/60 flex-shrink-0">
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="w-full px-3 py-2 text-[12px] text-secondary hover:text-main rounded border border-line-control/60 hover:border-line-control/60 disabled:opacity-50"
          >
            {loadingMore ? t('Loading…') : t('Load more')}
          </button>
        </div>
      )}
    </>
  )
}
