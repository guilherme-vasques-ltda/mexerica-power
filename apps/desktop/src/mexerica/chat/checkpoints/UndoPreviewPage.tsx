// The undo page, open in place of the conversation (MEP-1305): what goes back, what stays as it is
// and why, and the undo itself. No window: the page is the confirmation.
import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { SkeletonReveal } from '../../../components/SkeletonReveal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { PageCrumbs } from '../../shell/PageCrumbs'

import { blockText } from './skipCopy'
import { UndoItems } from './UndoItems'
import { closeUndoPage } from './undoPage'
import { UndoResult } from './UndoResult'
import { askCheckpoints, itemKey, refreshTurns } from './useCheckpoints'

import type { UndoOutcome, UndoPreview } from '../../../../shared/mexerica/turn-undo-screen'
import type { UndoPageState } from './undoPage'

type Loaded = UndoPreview | 'loading' | 'failed'
type Done = Extract<UndoOutcome, { ok: true }>
type Problem = { text: string; calm: boolean }

function usePreview(page: UndoPageState) {
  const [preview, setPreview] = useState<Loaded>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true

    void askCheckpoints({
      kind: 'preview',
      ...(page.remote && { remote: page.remote }),
      sessionId: page.sessionId,
      checkpointIds: page.checkpointIds,
    }).then((reply) => {
      if (!live) return
      if (!reply || (page.remote && reply.restorable.length && !reply.ticket)) setPreview('failed')
      else setPreview(reply)
    })

    return () => {
      live = false
    }
  }, [page.sessionId, page.checkpointIds, page.remote, attempt])

  return {
    preview,
    retry: () => {
      setPreview('loading')
      setAttempt((n) => n + 1)
    },
  }
}

const skeleton = (
  <div className="mt-6 rounded-xl border border-line-control/70 px-4">
    {[0, 1, 2].map((row) => (
      <div key={row} className="flex items-center gap-3 py-3">
        <div className="h-4 w-4 rounded bg-surface-sunken" />
        <div className="h-3 w-56 rounded bg-surface-sunken" />
        <div className="ml-auto h-3 w-16 rounded bg-surface-sunken" />
      </div>
    ))}
  </div>
)

const undoLabel = (count: number) =>
  count === 1 ? t('Undo 1 file') : t('Undo {count} files', { count })

export function UndoPreviewPage({ page, title }: { page: UndoPageState; title: string }) {
  const { preview, retry } = usePreview(page)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const ready = typeof preview === 'object' ? preview : null
  const chosen = new Set(ready?.restorable.map(itemKey).filter((key) => !picked || picked.has(key)))

  const [archive, setArchive] = useState('')
  const items = ready?.restorable.filter((item) => chosen.has(itemKey(item))) ?? []
  const canCopy =
    page.remote &&
    ready?.canCopy &&
    items.length > 0 &&
    items.length <= 100 &&
    items.every((item) => item.change !== 'created') &&
    items.reduce((sum, item) => sum + (item.beforeSize ?? 0), 0) <= 25 * 1024 * 1024

  async function saveCopy() {
    if (!page.remote || !ready?.ticket || !canCopy || busy) return
    setBusy(true)
    const result = await askCheckpoints({
      kind: 'copy',
      ticket: ready.ticket,
      remote: page.remote,
      sessionId: page.sessionId,
      rels: items.map((item) => item.rel),
    })

    setBusy(false)
    if (result?.archive) setArchive(result.archive)
    else setProblem({ text: t('Could not save. Try again.'), calm: false })
  }

  const undo = async () => {
    if (!ready || (page.remote && !ready.ticket)) return
    // A remote ticket is consumed even when the computer is busy. Review again before writing.
    if (page.remote && problem) {
      setPicked(chosen)
      setProblem(null)
      retry()

      return
    }
    setBusy(true)
    setProblem(null)
    const reply = await askCheckpoints({
      kind: 'restore',
      ...(page.remote && { remote: page.remote, ticket: ready.ticket }),
      sessionId: page.sessionId,
      checkpointIds: [...new Set(items.map((item) => item.checkpointId))],
      rels: [...new Set(items.map((item) => item.rel))],
    })

    setBusy(false)
    if (reply?.ok) setDone(reply)
    else if (reply) setProblem({ text: blockText(reply.block), calm: reply.block === 'undoing' })
    else setProblem({ text: t('Could not undo the files. Try again.'), calm: false })
    if (!page.remote) void refreshTurns(page.sessionId)
  }

  return (
    <div className="px-3 pb-6">
      <PageCrumbs
        home={title || t('Conversation')}
        trail={[{ label: t('Undo changes') }]}
        onHome={closeUndoPage}
      />
      <h1 className="text-[18px] font-semibold text-main">
        {page.remote ? t('Latest changes on the other computer') : t('Undo changes')}
      </h1>
      <p className="mt-1 text-[13px] text-secondary">
        {page.remote || page.checkpointIds
          ? t(
              'The conversation stays the same. Only the files go back to what they were before this Bot reply.',
            )
          : t(
              'The conversation stays the same. Only the files go back to what they were before the Bot replies.',
            )}
      </p>
      <p className="mt-1 text-[13px] text-secondary">
        {t(
          'Includes everything that changed in the folder while the Bot was replying, even what you saved in that time.',
        )}
      </p>
      <p className="mt-1 text-[12.5px] text-tertiary">
        {t('Bots that run in the cloud are not included here.')}
      </p>
      {preview === 'failed' && (
        <div className="mt-6 flex items-center gap-3 text-[13px] text-secondary">
          {t('Could not read the kept versions. Try again.')}
          <Button variant="secondary" size="xs" onClick={retry}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {archive && (
        <div className="mt-4 break-words">
          <p role="status">
            {t('Saved')} · <bdi>{archive}</bdi>
          </p>
          <Button size="sm" onClick={closeUndoPage}>
            {t('Back to the conversation')}
          </Button>
        </div>
      )}
      {preview !== 'failed' && !done && !archive && (
        <SkeletonReveal ready={Boolean(ready)} skeleton={skeleton}>
          {ready?.restorable.length === 0 && ready.skipped.length === 0 && (
            <p className="mt-6 text-[13px] text-tertiary">{t('Nothing to undo here.')}</p>
          )}
          {ready && ready.restorable.length > 0 && (
            <UndoItems
              title={t('Can go back')}
              items={ready.restorable}
              picked={chosen}
              onPick={(key, on) => {
                const next = new Set(chosen)

                if (on) next.add(key)
                else next.delete(key)
                setPicked(next)
              }}
            />
          )}
          {ready && ready.skipped.length > 0 && (
            <UndoItems title={t('Stay as they are')} items={ready.skipped} />
          )}
          {canCopy && !problem && (
            <Button
              className="mt-4 h-auto whitespace-normal"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void saveCopy()}
            >
              {t('Save previous versions in Downloads on the other computer')}
            </Button>
          )}
          {problem && (
            <p
              role="alert"
              className={`mt-4 flex items-center gap-2 text-[13px] ${problem.calm ? 'text-secondary' : 'text-status-warning'}`}
            >
              {!problem.calm && <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />}
              {problem.text}
            </p>
          )}
          {ready && (
            <div className="mt-6 flex items-center justify-end gap-2">
              {ready.restorable.length === 0 ? (
                <Button size="sm" onClick={closeUndoPage}>
                  {t('Back to the conversation')}
                </Button>
              ) : (
                <>
                  <Button variant="ghost" size="sm" onClick={closeUndoPage}>
                    {t('Cancel')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || (chosen.size === 0 && !(page.remote && problem))}
                    onClick={() => void undo()}
                  >
                    {busy ? t('Undoing…') : problem ? t('Try again') : undoLabel(chosen.size)}
                  </Button>
                </>
              )}
            </div>
          )}
        </SkeletonReveal>
      )}
      {done && <UndoResult outcome={done} />}
    </div>
  )
}
