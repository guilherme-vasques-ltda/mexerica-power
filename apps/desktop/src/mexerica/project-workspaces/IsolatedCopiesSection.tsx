// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { LoadFailed } from '../../views/settings/shared.tsx'

import { CopyItem } from './CopyItem.tsx'
import { comparableCopyPairs, copyRows, runLimited, summarize } from './isolated-copies.ts'
import { workspaceRequest } from './projectWorkspaceClient.ts'

import type { WorkspaceSetRecord, WorktreeRecord } from './contract.ts'
import type { RowState } from './CopyItem.tsx'
import type { CopyRow } from './isolated-copies.ts'

const EMPTY_CLASSES =
  'rounded-lg border border-line-control/60 bg-surface p-4 text-[13px] text-tertiary'

async function conversationActive(sessionId: string, teamId: string) {
  try {
    const detail = await api.agentGetConversation(sessionId, teamId, { messages: 'omit' })

    return Boolean(detail.activeRun) || detail.runtimeState?.state === 'active'
  } catch {
    return false
  }
}

export function IsolatedCopiesSection({
  teamId,
  onOpenConversation,
  isActive = conversationActive,
  advice,
}: {
  teamId: string
  onOpenConversation?: (sessionId: string) => void
  advice?: (counts: number[]) => React.ReactNode
  isActive?: (sessionId: string, teamId: string) => Promise<boolean>
}) {
  const [copies, setCopies] = useState<{
    records: WorktreeRecord[]
    sets: WorkspaceSetRecord[]
  } | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [states, setStates] = useState<Record<string, RowState>>({})
  const [comparing, setComparing] = useState(false)
  const gone = useRef(false)

  useEffect(() => {
    gone.current = false

    return () => {
      gone.current = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = () => {
      void Promise.all([
        workspaceRequest('project-workspaces:copies', teamId, {}),
        workspaceRequest('project-workspaces:sets', teamId, null),
      ])
        .then(([records, sets]) => {
          if (cancelled) return
          setCopies({ records, sets })
          setFailed(false)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setFailed(true)
          toast.apiError(t('Could not load isolated copies'), err)
        })
    }

    load()
    window.addEventListener('focus', load)

    return () => {
      cancelled = true
      window.removeEventListener('focus', load)
    }
  }, [teamId, attempt])

  const rows = copies ? copyRows(copies.records, copies.sets) : []
  const pairs = comparableCopyPairs(rows)
  const showingComparison = comparing && pairs.length > 0
  const shape = rows
    .map((row) => `${row.key}:${row.members.map((m) => m.state).join(',')}`)
    .join('|')
  const rowsRef = useRef(rows)

  useEffect(() => {
    rowsRef.current = rows
  })

  const patch = useCallback((key: string, next: Partial<RowState>) => {
    if (gone.current) return
    setStates((current) => ({ ...current, [key]: { ...current[key], ...next } }))
  }, [])

  const loadStatus = useCallback(
    async (row: CopyRow) => {
      try {
        const raw = row.setId
          ? (
              await workspaceRequest('project-workspaces:set-status', teamId, { id: row.setId })
            ).members
              .filter((member) => !member.closed)
              .map((member) => member.status)
          : [await workspaceRequest('project-workspaces:status', teamId, { id: row.lead.id })]
        const busy = row.lead.sessionId ? await isActive(row.lead.sessionId, teamId) : false

        patch(row.key, {
          status: summarize(raw),
          busy,
          baseChanged:
            !row.setId && Boolean(raw[0]?.baseTip && raw[0].baseTip !== row.lead.baseCommit),
        })
      } catch {
        patch(row.key, { status: undefined, baseChanged: false })
      }
    },
    [teamId, isActive, patch],
  )

  const loadSize = useCallback(
    async (row: CopyRow) => {
      try {
        const { bytes } = await workspaceRequest('project-workspaces:usage', teamId, {
          id: row.lead.id,
        })

        patch(row.key, { bytes: typeof bytes === 'number' ? bytes : null })
      } catch {
        patch(row.key, { bytes: null })
      }
    },
    [teamId, patch],
  )

  useEffect(() => {
    let cancelled = false
    const stop = () => cancelled || gone.current
    const current = rowsRef.current

    void runLimited(current, 3, stop, loadStatus)
    void runLimited(
      current.filter((row) => !row.setId),
      2,
      stop,
      loadSize,
    )

    return () => {
      cancelled = true
    }
  }, [shape, loadStatus, loadSize, copies])

  async function openFolder(row: CopyRow) {
    try {
      await workspaceRequest('project-workspaces:action', teamId, {
        id: row.lead.id,
        action: 'folder',
      })
    } catch (err) {
      toast.apiError(t('Could not open the folder'), err)
    }
  }

  let body
  const visible = rows.filter((row) => !row.finished)

  if (!copies) {
    body = failed ? (
      <LoadFailed
        message={t('Couldn’t load isolated copies.')}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    ) : (
      <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-surface-muted" />
    )
  } else if (visible.length === 0) {
    body = <p className={EMPTY_CLASSES}>{t('No isolated copies on this computer.')}</p>
  } else {
    body = (
      <div className="space-y-2">
        {pairs.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setComparing((value) => !value)}
          >
            {showingComparison ? t('Show all') : t('Compare versions')}
          </Button>
        )}
        {showingComparison ? (
          <div className="space-y-2">
            {pairs.map((pair) => (
              <div key={pair.map((row) => row.key).join(':')}>
                <ul className="grid gap-2 md:grid-cols-2">
                  {pair.map((row) => (
                    <CopyItem
                      key={row.key}
                      row={row}
                      state={states[row.key] ?? {}}
                      onOpenFolder={() => void openFolder(row)}
                      onOpenConversation={onOpenConversation}
                    />
                  ))}
                </ul>
                {pair.length === 2 &&
                  pair.every((row) => {
                    const state = states[row.key]

                    return (
                      state?.status &&
                      !state.status.missing &&
                      !state.busy &&
                      !state.status.operation &&
                      !state.status.locked
                    )
                  }) &&
                  advice?.(pair.map((row) => states[row.key]!.status!.changed))}
              </div>
            ))}
          </div>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line-control/60">
            {visible.map((row) => (
              <CopyItem
                key={row.key}
                row={row}
                state={states[row.key] ?? {}}
                onOpenFolder={() => void openFolder(row)}
                onOpenConversation={onOpenConversation}
              />
            ))}
          </ul>
        )}
      </div>
    )
  }

  return (
    <section aria-labelledby="isolated-copies-title" className="space-y-2">
      <div>
        <h2 id="isolated-copies-title" className="text-[16px] font-semibold text-main">
          {t('Isolated copies')}
        </h2>
        <p className="mt-1 text-[13px] text-tertiary">
          {t(
            'Folders Mexerica created so your Bots can work without touching your project. Sizes appear as they are measured.',
          )}
        </p>
      </div>
      {body}
    </section>
  )
}
