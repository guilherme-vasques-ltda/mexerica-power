// New sub-issues, one per line. One that fails does not lose the others, and trying again
// creates only what is missing.
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { offlineFallback, refreshIssues } from '../actions'
import { issuesCall } from '../client'
import { useBoard } from '../context'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'

export function NewSubIssues({ parent, onClose }: { parent: Issue; onClose: () => void }) {
  const { at } = useBoard()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState(0)
  /** The ids of the lines that failed: the same line sent again asks for the same issue. */
  const kept = useRef<{ id: string; title: string }[]>([])

  const create = async () => {
    const titles = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)

    if (!titles.length || busy) return
    const left = [...kept.current]
    const drafts = titles.map((title) => {
      const found = left.findIndex((each) => each.title === title)

      return found < 0 ? { id: crypto.randomUUID(), title } : left.splice(found, 1)[0]
    })
    const failed: typeof drafts = []
    let why: unknown

    setBusy(true)
    for (const { id, title } of drafts)
      try {
        await issuesCall(at.teamId, {
          kind: 'projectIssueCreate',
          projectId: at.projectId,
          draft: {
            id,
            title,
            parentId: parent.id,
            teamId: parent.team.id,
            ...(parent.project && { projectId: parent.project.id }),
            ...(parent.cycle && { cycleId: parent.cycle.id }),
          },
        })
      } catch (error) {
        why = error
        failed.push({ id, title })
      }
    kept.current = failed
    setBusy(false)
    setMissing(failed.length)
    setText(failed.map((each) => each.title).join('\n'))
    refreshIssues(at)
    if (failed.length)
      toast.apiError(t('Could not create the issue'), why, { fallback: offlineFallback() })
  }

  return (
    <div className="border-t border-line-control/60 px-2.5 py-2">
      <div className="flex items-end gap-1.5">
        <textarea
          autoFocus
          rows={Math.min(8, text.split('\n').length)}
          aria-label={t('Sub-issue title')}
          placeholder={t('Sub-issue title. Paste several lines to create several.')}
          dir="auto"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              void create()
            }
          }}
          className="min-h-9 min-w-0 flex-1 resize-none rounded-lg border border-line-control bg-surface-raised px-2.5 py-1.5 text-[13px] text-main outline-none focus:border-line-focus"
        />
        <Button size="sm" disabled={busy || !text.trim()} onClick={() => void create()}>
          {busy ? t('Creating…') : t('Create|verb')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('Close')}
        </Button>
      </div>
      {missing > 0 && (
        <p role="alert" className="mt-1 text-[12.5px] text-status-danger">
          {t('Not created: {count}. The lines are still here to try again.', { count: missing })}
        </p>
      )}
    </div>
  )
}
