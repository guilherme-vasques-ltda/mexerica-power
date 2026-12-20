// The undo page, open in place of the conversation (MEP-1305): what goes back, what is left out
// and why, and the undo itself. No window: the page is the confirmation.
import { useEffect, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { PageCrumbs } from '../../shell/PageCrumbs'

import { filesText } from './skipCopy'
import { closeUndoPage } from './undoPage'
import { askCheckpoints, itemKey, refreshTurns } from './useCheckpoints'
import { UndoItems } from './UndoItems'
import { UndoResult } from './UndoResult'

import type { UndoOutcome, UndoPreview } from '../../../../shared/mexerica/turn-undo-screen'
import type { UndoPageState } from './undoPage'

type Loaded = UndoPreview | 'loading' | 'failed'

function usePreview(page: UndoPageState) {
  const [preview, setPreview] = useState<Loaded>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true

    void askCheckpoints({
      kind: 'preview',
      sessionId: page.sessionId,
      checkpointIds: page.checkpointIds,
    }).then((reply) => live && setPreview(reply ?? 'failed'))

    return () => {
      live = false
    }
  }, [page.sessionId, page.checkpointIds, attempt])

  return {
    preview,
    retry: () => {
      setPreview('loading')
      setAttempt((n) => n + 1)
    },
  }
}

export function UndoPreviewPage({ page, title }: { page: UndoPageState; title: string }) {
  const { preview, retry } = usePreview(page)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<UndoOutcome | null>(null)
  const ready = typeof preview === 'object' ? preview : null
  const chosen = picked ?? new Set(ready?.restorable.map(itemKey))

  const undo = async () => {
    if (!ready) return
    setBusy(true)
    const items = ready.restorable.filter((item) => chosen.has(itemKey(item)))
    const reply = await askCheckpoints({
      kind: 'restore',
      sessionId: page.sessionId,
      checkpointIds: [...new Set(items.map((item) => item.checkpointId))],
      rels: [...new Set(items.map((item) => item.rel))],
    })

    setOutcome(reply ?? { ok: false, block: 'unknown' })
    setBusy(false)
    void refreshTurns(page.sessionId)
  }

  return (
    <div className="px-3 pb-6">
      <PageCrumbs
        home={title || t('Conversation')}
        trail={[{ label: t('Undo changes') }]}
        onHome={closeUndoPage}
      />
      <h1 className="text-[18px] font-semibold text-main">{t('Undo changes')}</h1>
      <p className="mt-1 text-[13px] text-secondary">
        {t(
          'The conversation stays the same. Only the files go back to what they were before the round.',
        )}
      </p>
      <p className="mt-1 text-[13px] text-secondary">
        {t(
          'Includes everything that changed in the folder during the round, even what you saved in that time.',
        )}
      </p>
      <p className="mt-1 text-[12.5px] text-tertiary">
        {t('Bots that run in the cloud are not included here.')}
      </p>
      {preview === 'loading' && (
        <div aria-hidden className="mt-6 h-24 animate-pulse rounded-xl bg-surface-muted" />
      )}
      {preview === 'failed' && (
        <div className="mt-6 flex items-center gap-3 text-[13px] text-secondary">
          {t('Could not read the kept versions. Try again.')}
          <Button variant="secondary" size="xs" onClick={retry}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {ready && !outcome && (
        <>
          {ready.restorable.length === 0 && ready.skipped.length === 0 && (
            <p className="mt-6 text-[13px] text-tertiary">{t('Nothing to undo here.')}</p>
          )}
          {ready.restorable.length > 0 && (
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
          {ready.skipped.length > 0 && <UndoItems title={t('Left out')} items={ready.skipped} />}
          <div className="mt-6 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={closeUndoPage}>
              {t('Cancel')}
            </Button>
            <Button size="sm" disabled={busy || chosen.size === 0} onClick={() => void undo()}>
              {busy ? t('Undoing…') : t('Undo {files}', { files: filesText(chosen.size) })}
            </Button>
          </div>
        </>
      )}
      {outcome && <UndoResult outcome={outcome} />}
    </div>
  )
}
