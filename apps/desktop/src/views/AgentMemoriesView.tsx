// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'

import { ContextMenu } from '../components/ContextMenu'
import { AppAlertDialog } from '../components/ui/alert-dialog'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useToolbarSlot } from '../hooks/useToolbarControls'
import { t } from '../i18n'
import { MemoryCenter } from '../mexerica/memory-center/MemoryCenter'
import { MemoryOpeningNotice } from '../mexerica/memory-center/MemoryOpeningNotice'
import { useCenterRead } from '../mexerica/memory-center/queries'
import { ReviewBar } from '../mexerica/memory-center/ReviewBar'
import { useMemoryOpening } from '../mexerica/memory-center/useMemoryOpening'

import { applyFilter } from './cloud/shared'
import { MemoryDetailPane } from './memories/MemoryDetailPane'
import { MemoryRows } from './memories/MemoryRows'
import { useMemoriesList } from './memories/useMemoriesList'
import { useMemoryActions } from './memories/useMemoryActions'
import { useMemoryScorecard } from './memories/useMemoryScorecard'
import { useResetOnKey } from './useResetOnKey'

import type { AgentMemoryScope } from '../api'
import type { MemoryTab } from '../mexerica/memory-center/MemoryCenter'

type Props = {
  teamId: string
  filter: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  /** Open a fresh agent chat and auto-send the given prompt. */
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
}

export function AgentMemoriesView({ tab, ...props }: Props & { tab: MemoryTab }) {
  const me = useCurrentUser()

  if (!me?.id || !props.teamId) return null
  const owner = { teamId: props.teamId, userId: me.id }

  return (
    <MemoryCenter
      key={JSON.stringify([me.id, props.teamId])}
      tab={tab}
      owner={owner}
      filter={props.filter}
      onCount={props.onCount}
    >
      {(scope) => <MemoryList key={scope} {...props} scope={scope} userId={me.id} />}
    </MemoryCenter>
  )
}

function MemoryList({
  scope,
  userId,
  teamId,
  filter,
  refreshKey,
  onCount,
  onLoading,
  onOpenAgentChat,
}: Props & { scope: AgentMemoryScope; userId: string }) {
  const list = useMemoriesList({ teamId, userId, scope, refreshKey, onLoading })
  const {
    stateFilter,
    state,
    selectedId,
    setSelectedId,
    selectedMemory,
    setSelectedMemory,
    detailLoading,
    setDetailLoading,
    removeFromList,
    setConfirmDelete,
    detailRequestRef,
    reload,
  } = list
  const opening = useMemoryOpening({ teamId, userId }, scope)

  useResetOnKey(stateFilter, opening.close)
  const actions = useMemoryActions({
    teamId,
    scope,
    stateFilter,
    removeFromList: (id) => {
      removeFromList(id)
      opening.close()
    },
    selectedId,
    setSelectedId,
    setSelectedMemory,
    setDetailLoading,
    setConfirmDelete,
    detailRequestRef,
    reload,
  })

  // Client-side, like every other list in the app. The API has no search
  // parameter, so this only sees what has been paged in — "Load more" stays
  // available under an active filter so the rest can be pulled in and matched.
  const rows = useMemo(
    () =>
      applyFilter(
        state.kind === 'ready' ? state.memories : [],
        filter,
        (m) => `${m.type} ${m.text} ${m.categories.join(' ')}`,
      ),
    [state, filter],
  )

  useEffect(() => {
    onCount?.(rows.length)
  }, [rows.length, onCount])

  const { data: settings } = useCenterRead(
    { teamId, userId },
    { op: 'settings' },
    scope === 'personal' && stateFilter === 'live',
  )
  const usable =
    state.kind !== 'ready' || (state.enabled && (state.memories.length > 0 || list.freshness))
  // A server that counts what needs a check also filters and changes several at once.
  const checks =
    scope === 'personal' && stateFilter === 'live' && usable ? settings?.checks : undefined
  const { scores } = useMemoryScorecard(teamId, rows)
  const row = rows.find((memory) => memory.id === selectedId)
  const chosen =
    row &&
    selectedMemory?.id === row.id &&
    (selectedMemory.governance?.revision ?? 0) >= (row.governance?.revision ?? 0)
      ? selectedMemory
      : row
  const selected = chosen ?? opening.memory
  const { openMemory, restoreMemory, canAct, canManage } = actions

  return (
    <div className="flex-1 flex min-h-0">
      <MemoryListTools list={list} actions={actions} />
      <div
        className={clsx(
          'flex flex-col min-h-0',
          selected ? 'flex-1 min-w-0 border-r border-line-control/60' : 'flex-1 min-w-0',
        )}
      >
        <MemoryOpeningNotice opening={opening} />
        {checks && (
          <ReviewBar
            owner={{ teamId, userId }}
            checks={checks}
            freshness={list.freshness}
            onFreshness={list.setFreshness}
            selected={rows.flatMap(({ id }) => {
              const revision = list.checked.get(id)

              return revision === undefined ? [] : [{ id, revision }]
            })}
            onClear={() => list.setCheckedIds(new Set())}
          />
        )}
        <MemoryRows
          list={{ ...list, selectedId: selected?.id ?? null }}
          selectable={Boolean(checks)}
          openMemory={(memory) => {
            opening.close()

            return openMemory(memory)
          }}
          scope={scope}
          rows={rows}
          scores={scores}
          filter={filter}
          onOpenAgentChat={onOpenAgentChat}
        />
      </div>
      {selected && (
        <MemoryDetailPane
          key={selected.id}
          userId={userId}
          removed={stateFilter === 'removed'}
          canManage={canManage}
          memory={selected}
          teamId={teamId}
          onRecall={(recallMode) =>
            setSelectedMemory((old) =>
              old?.id === selected.id ? { ...selected, recallMode } : old,
            )
          }
          score={scores[selected.id]}
          scope={scope}
          loading={detailLoading}
          onRestore={
            stateFilter === 'removed' && canAct(selected)
              ? () => void restoreMemory(selected)
              : undefined
          }
          onDelete={
            stateFilter === 'live' && canAct(selected)
              ? () => setConfirmDelete(selected)
              : undefined
          }
          onClose={() => {
            setSelectedId(null)
            setSelectedMemory(null)
            opening.close()
          }}
        />
      )}
    </div>
  )
}

function MemoryListTools({
  list,
  actions,
}: {
  list: ReturnType<typeof useMemoriesList>
  actions: ReturnType<typeof useMemoryActions>
}) {
  const {
    menu,
    setMenu,
    stateFilter,
    setStateFilter,
    confirmDelete,
    setConfirmDelete,
    deleteReason,
    setDeleteReason,
    isActive,
  } = list
  const { canAct, buildMenu, deleteMemory } = actions
  const controlsSlot = useToolbarSlot('left', isActive)

  return (
    <>
      {menu && canAct(menu.memory) && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={buildMenu(menu.memory)}
          onClose={() => setMenu(null)}
        />
      )}
      {confirmDelete && canAct(confirmDelete) && (
        <AppAlertDialog
          open
          title={t('Remove memory')}
          description={
            <div className="space-y-2.5">
              <p>{t('Remove this memory? You can restore it later from Removed.')}</p>
              <textarea
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder={t('Why remove it? (optional — e.g. wrong, outdated, duplicate)')}
                rows={2}
                maxLength={300}
                className="w-full resize-none rounded-md bg-surface-sunken border border-line-control px-2.5 py-1.5 text-[12.5px] text-main placeholder:text-tertiary outline-none focus:border-line-control transition-colors"
              />
            </div>
          }
          confirmLabel={t('Remove')}
          destructive
          onConfirm={() => deleteMemory(confirmDelete, deleteReason.trim() || undefined)}
          onClose={() => {
            setConfirmDelete(null)
            setDeleteReason('')
          }}
        />
      )}
      {controlsSlot &&
        createPortal(
          <div className="flex items-center gap-1">
            {(['live', 'removed'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={stateFilter === s}
                onClick={() => setStateFilter(s)}
                className={clsx(
                  'h-7 px-2.5 text-[12px] rounded-md transition-colors capitalize',
                  stateFilter === s
                    ? 'bg-surface-sunken text-main'
                    : 'text-tertiary hover:text-secondary hover:bg-state-hover',
                )}
              >
                {s === 'live' ? t('Active') : t('Removed')}
              </button>
            ))}
          </div>,
          controlsSlot,
        )}
    </>
  )
}
