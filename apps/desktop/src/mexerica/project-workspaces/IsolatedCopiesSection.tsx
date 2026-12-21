// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { LoadFailed } from '../../views/settings/shared.tsx'

import { CopyItem } from './CopyItem.tsx'
import { copyRows, runLimited, summarize } from './isolated-copies.ts'
import { plainActionError } from './plain-status.ts'
import { refreshWorktrees, workspaceRequest } from './projectWorkspaceClient.ts'
import { useProjectWorkspaces } from './useProjectWorkspaces.ts'

import type { WorkspaceSetRecord } from './contract.ts'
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
}: {
  teamId: string
  onOpenConversation?: (sessionId: string) => void
  isActive?: (sessionId: string, teamId: string) => Promise<boolean>
}) {
  const records = useProjectWorkspaces(teamId)
  const [sets, setSets] = useState<WorkspaceSetRecord[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [states, setStates] = useState<Record<string, RowState>>({})
  const gone = useRef(false)

  useEffect(() => {
    gone.current = false

    return () => {
      gone.current = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    void workspaceRequest('project-workspaces:sets', teamId, null)
      .then((next) => {
        if (cancelled) return
        setSets(next)
        setFailed(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setFailed(true)
        toast.apiError(t('Could not load isolated copies'), err)
      })

    return () => {
      cancelled = true
    }
  }, [teamId, attempt, records])

  const rows = sets ? copyRows(records, sets) : []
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

        patch(row.key, { raw, status: summarize(raw), busy })
      } catch {
        patch(row.key, { raw: undefined, status: undefined })
      }
    },
    [teamId, isActive, patch],
  )

  const loadSize = useCallback(
    async (row: CopyRow) => {
      try {
        const { bytes } = await workspaceRequest(
          'project-workspaces:usage',
          teamId,
          row.setId ? { setId: row.setId } : { id: row.lead.id },
        )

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
      current.filter((row) => !row.finished),
      2,
      stop,
      loadSize,
    )

    return () => {
      cancelled = true
    }
  }, [shape, loadStatus, loadSize])

  async function act(row: CopyRow, run: () => Promise<unknown>, failure: string) {
    patch(row.key, { working: true })
    try {
      await run()
    } catch (err) {
      toast.apiError(failure, err, { fallback: plainActionError(err) })
    } finally {
      await refreshWorktrees(teamId).catch(() => {})
      await loadStatus(row)
      patch(row.key, { working: false })
      void loadSize(row)
    }
  }

  const discard = (row: CopyRow) =>
    act(
      row,
      () =>
        row.setId
          ? workspaceRequest('project-workspaces:set-action', teamId, {
              id: row.setId,
              action: 'discard',
            })
          : workspaceRequest('project-workspaces:action', teamId, {
              id: row.lead.id,
              action: 'discard',
            }),
      t('Could not delete the folder'),
    )

  let body
  const visible = rows.filter((row) => !row.finished || states[row.key]?.status?.branchKept)

  if (!sets) {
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
      <ul className="overflow-hidden rounded-lg border border-line-control/60">
        {visible.map((row) => (
          <CopyItem
            key={row.key}
            row={row}
            state={states[row.key] ?? {}}
            onOpenFolder={() =>
              void act(
                row,
                () =>
                  workspaceRequest('project-workspaces:action', teamId, {
                    id: row.lead.id,
                    action: 'folder',
                  }),
                t('Could not open the folder'),
              )
            }
            onOpenConversation={onOpenConversation}
            onDiscard={() => void discard(row)}
            onDeleteBranch={() =>
              void act(
                row,
                () =>
                  workspaceRequest('project-workspaces:action', teamId, {
                    id: row.lead.id,
                    action: 'delete-branch',
                  }),
                t('Could not delete the branch'),
              )
            }
          />
        ))}
      </ul>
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
