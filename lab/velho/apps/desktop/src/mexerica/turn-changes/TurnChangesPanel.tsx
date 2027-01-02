// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FileDiff, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { composerDraftKey } from '../../components/agent/panel/composerDrafts.ts'
import { Button } from '../../components/ui/button.tsx'
import { Switch } from '../../components/ui/Switch.tsx'
import { Tooltip } from '../../components/ui/tooltip.tsx'
import { useCurrentUser } from '../../hooks/useCurrentUser.ts'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab.ts'
import { t } from '../../i18n/index.ts'
import { ChangedFilesTree } from '../../views/github-repo/ChangedFilesTree.tsx'
import { useDraftCitations } from '../citations/citationStore.ts'
import { workspaceRequest } from '../project-workspaces/projectWorkspaceClient.ts'

import { NO_DIFF_COMMENT_DRAFTS, useDiffCommentDrafts } from './diffCommentDrafts.ts'
import { DiffDraftRecovery } from './DiffDraftRecovery.tsx'
import { DiffFile } from './DiffFile.tsx'
import { PanelErrorBoundary } from './PanelErrorBoundary.tsx'
import {
  setTurnChangesColorBlind,
  setTurnChangesIgnoreWhitespace,
  setTurnChangesLayout,
  useTurnChangesColorBlind,
  useTurnChangesEnabled,
  useTurnChangesIgnoreWhitespace,
  useTurnChangesLayout,
} from './preference.ts'
import {
  diffCommentSummary,
  summaryText,
  toGithubFile,
  unavailableMessage,
} from './turnChangesText.ts'
import { filesDrawnAtOnce } from './useDrawnNearScreen.ts'

import type { TaskChanges } from '../project-workspaces/contract.ts'
import type { TurnChangesLayout } from './preference.ts'

function LayoutButton({
  layout,
  current,
  label,
  onChange,
}: {
  layout: TurnChangesLayout
  current: TurnChangesLayout
  label: string
  onChange: (layout: TurnChangesLayout) => void
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={layout === current ? 'secondary' : 'ghost'}
      aria-pressed={layout === current}
      onClick={() => onChange(layout)}
    >
      {label}
    </Button>
  )
}

function TurnChangesPanelBody({
  teamId,
  worktreeId,
  visible,
  draftKey,
}: {
  teamId: string
  worktreeId: string
  visible: boolean
  draftKey?: string
}) {
  const enabled = useTurnChangesEnabled()
  const layout = useTurnChangesLayout()
  const ignoreWhitespace = useTurnChangesIgnoreWhitespace()
  const colorBlind = useTurnChangesColorBlind()
  const { draftsByFile, updateDraft } = useDiffCommentDrafts()
  const draftCitations = useDraftCitations(draftKey)
  const [data, setData] = useState<TaskChanges>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const sequence = useRef(0)
  const files = useMemo(() => (data?.state === 'ready' ? data.files : []), [data])
  const githubFiles = useMemo(() => files.map(toGithubFile), [files])
  const drawnAtOnce = useMemo(() => filesDrawnAtOnce(files), [files])
  const diffCommentCount = useMemo(() => {
    if (!draftKey) return 0
    const paths = new Set(files.map((file) => file.path))

    return draftCitations.filter(
      (citation) => citation.source.kind === 'diff' && paths.has(citation.source.filePath),
    ).length
  }, [draftCitations, draftKey, files])

  const load = useCallback(async () => {
    const current = ++sequence.current

    setLoading(true)
    setFailed(false)
    try {
      const next = await workspaceRequest('project-workspaces:changes', teamId, {
        id: worktreeId,
        ignoreWhitespace,
      })

      if (current !== sequence.current) return
      setData(next)
    } catch {
      if (current !== sequence.current) return
      setFailed(true)
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }, [teamId, worktreeId, ignoreWhitespace])

  useEffect(() => {
    if (!enabled || !visible) return
    void Promise.resolve().then(() => load())
  }, [enabled, visible, load])

  if (!enabled) {
    return (
      <section aria-label={t('What the Bot changed')} className="min-w-0 flex-1 p-4 text-main">
        <h2 className="text-sm font-semibold">{t('What the Bot changed')}</h2>
        <p className="mt-3 text-[13px] text-secondary">
          {t('This panel is turned off in Settings.')}
        </p>
      </section>
    )
  }

  const ready = data?.state === 'ready' ? data : undefined
  const recovery = { ready: failed ? undefined : ready, draftsByFile, updateDraft, layout }

  return (
    <section
      aria-label={t('What the Bot changed')}
      className="flex min-w-0 flex-1 flex-col overflow-hidden p-4 text-main"
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <FileDiff className="h-4 w-4 shrink-0 text-tertiary" aria-hidden strokeWidth={1.8} />
            <h2 className="truncate text-sm font-semibold">{t('What the Bot changed')}</h2>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden strokeWidth={1.8} />
            {t('Refresh')}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-secondary">
          <div className="flex items-center gap-1" role="group" aria-label={t('Scope')}>
            <Button type="button" size="xs" variant="secondary" aria-pressed>
              {t('Whole task')}
            </Button>
            <Tooltip content={t('Coming soon')} trigger={<span className="inline-flex" />}>
              <Button type="button" size="xs" variant="ghost" disabled>
                {t('Last round')}
              </Button>
            </Tooltip>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label={t('Layout')}>
            <LayoutButton
              layout="stacked"
              current={layout}
              label={t('Stacked')}
              onChange={setTurnChangesLayout}
            />
            <LayoutButton
              layout="side-by-side"
              current={layout}
              label={t('Side by side')}
              onChange={setTurnChangesLayout}
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch
              label={t('Ignore whitespace')}
              checked={ignoreWhitespace}
              onChange={setTurnChangesIgnoreWhitespace}
            />
            <span>{t('Ignore whitespace')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              label={t('Color-blind friendly colors')}
              checked={colorBlind}
              onChange={setTurnChangesColorBlind}
            />
            <span>{t('Color-blind friendly colors')}</span>
          </div>
        </div>
        {diffCommentCount > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
            <span className="font-medium text-main tabular-nums">
              {diffCommentSummary(diffCommentCount)}
            </span>
            <span className="text-tertiary">
              {t('They go to the Bot when you send the message.')}
            </span>
          </div>
        )}
      </header>
      {loading && (
        <p role="status" className="mt-4 text-[13px] text-tertiary">
          {t('Loading…')}
        </p>
      )}
      {!loading && failed && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-secondary"
        >
          <span>{t('Could not load the changes. Try again.')}</span>
          <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {!loading && !failed && data?.state === 'unavailable' && (
        <p role="status" className="mt-4 text-[13px] text-secondary">
          {unavailableMessage(data.reason)}
        </p>
      )}
      {!loading && <DiffDraftRecovery {...recovery} />}
      {!loading && !failed && ready && (
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-secondary">
            <span className="tabular-nums">{summaryText(ready)}</span>
            {(ready.truncated || ready.omittedFiles > 0) && (
              <span className="text-tertiary">{t('Some files are too large to show here.')}</span>
            )}
          </div>
          {!draftKey && (
            <p className="mt-2 text-[12px] text-tertiary">
              {t('Open this panel from a conversation to comment.')}
            </p>
          )}
          {ready.files.length === 0 ? (
            <p className="mt-6 text-[13px] text-secondary">{t('No changes yet')}</p>
          ) : (
            <div className="mt-3 flex min-h-0 flex-1 gap-3">
              <aside
                className="w-56 shrink-0 overflow-auto rounded-lg bg-surface-panel p-1 scrollbar-thin"
                aria-label={t('Files')}
              >
                <ChangedFilesTree files={githubFiles} />
              </aside>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-auto scrollbar-thin">
                {ready.files.map((file, index) => (
                  <DiffFile
                    key={file.path}
                    file={file}
                    layout={layout}
                    colorBlind={colorBlind}
                    draftKey={draftKey}
                    drawAtOnce={index < drawnAtOnce}
                    base={ready.base}
                    drafts={draftsByFile.get(file.path) ?? NO_DIFF_COMMENT_DRAFTS}
                    updateDraft={updateDraft}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export function TurnChangesPanel({
  teamId,
  worktreeId,
  visible,
}: {
  teamId: string
  worktreeId: string
  visible: boolean
}) {
  const user = useCurrentUser()
  const { conversationId } = useWorkspaceTab()
  const draftKey = conversationId ? composerDraftKey(teamId, conversationId) : undefined

  return (
    <PanelErrorBoundary key={JSON.stringify([user?.id, teamId, worktreeId, conversationId])}>
      <TurnChangesPanelBody {...{ teamId, worktreeId, visible, draftKey }} />
    </PanelErrorBoundary>
  )
}
