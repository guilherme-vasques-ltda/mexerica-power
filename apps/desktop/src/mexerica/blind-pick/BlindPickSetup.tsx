import { AlertTriangle, History } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { BLIND_PICK_LIMITS } from './contract'

import type { BlindPickView, CreateBlindPickPayload } from './contract'

export type TaskOption = { sessionId: string; title: string }

type Props = {
  sourceSessionId: string
  tasks: TaskOption[]
  history: BlindPickView[]
  pending: boolean
  onCreate: (input: CreateBlindPickPayload) => void
  onSelect: (view: BlindPickView) => void
}

function statusBadge(status: BlindPickView['status']): string {
  if (status === 'open') return t('Open|blindPick')
  if (status === 'picked') return t('Picked|blindPick')

  return t('Discarded|blindPick')
}

export function BlindPickSetup({
  sourceSessionId,
  tasks,
  history,
  pending,
  onCreate,
  onSelect,
}: Props) {
  const [promptSummary, setPromptSummary] = useState('')
  const [secondSessionId, setSecondSessionId] = useState('')
  const [firstText, setFirstText] = useState('')
  const [secondText, setSecondText] = useState('')

  const resolvedSecondId = secondSessionId || (tasks[0]?.sessionId ?? '')
  const trimmedSecondId = resolvedSecondId.trim()
  const canStart =
    !pending &&
    Boolean(trimmedSecondId) &&
    trimmedSecondId !== sourceSessionId &&
    Boolean(firstText.trim()) &&
    Boolean(secondText.trim())

  const submit = () => {
    if (!canStart) return
    const summary = promptSummary.trim()

    onCreate({
      sourceSessionId,
      ...(summary ? { promptSummary: summary } : {}),
      candidates: [
        { sessionId: sourceSessionId, text: firstText.trim() },
        { sessionId: trimmedSecondId, text: secondText.trim() },
      ],
    })
  }

  return (
    <div className="space-y-4">
      <div
        role="note"
        className="flex gap-2.5 rounded-lg border border-line-control bg-surface-muted p-3 text-[12.5px] leading-5 text-secondary"
      >
        <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-main" />
        <p>
          {t(
            'Running two independent attempts uses roughly 2× AI credits and time. Always opt-in.',
          )}
        </p>
      </div>

      <label className="block space-y-1">
        <span className="font-medium text-main">{t('Deliverable summary (optional)')}</span>
        <input
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={BLIND_PICK_LIMITS.prompt}
          value={promptSummary}
          placeholder={t('What you asked for, e.g. Q4 financial close or client proposal.')}
          onChange={(event) => setPromptSummary(event.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="font-medium text-main">{t('Attempt 1 (current task)')}</span>
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={4}
          maxLength={BLIND_PICK_LIMITS.candidateText}
          value={firstText}
          placeholder={t('Paste the final deliverable from Attempt 1.')}
          onChange={(event) => setFirstText(event.target.value)}
        />
      </label>

      <div className="space-y-2">
        <div className="space-y-1">
          <span className="block font-medium text-main">{t('Second task')}</span>
          {tasks.length > 0 ? (
            <AppSelect
              value={resolvedSecondId}
              onValueChange={setSecondSessionId}
              placeholder={t('Choose a second task')}
              ariaLabel={t('Second task')}
              options={tasks.map((task) => ({
                value: task.sessionId,
                label: task.title,
              }))}
            />
          ) : (
            <div className="space-y-1">
              <p className="text-[12px] text-secondary">
                {t('No other visible tasks found. Enter a task ID below.')}
              </p>
              <input
                aria-label={t('Second task ID')}
                className={`${fieldClass} h-9 w-full px-3`}
                value={secondSessionId}
                placeholder={t('Second task ID')}
                onChange={(event) => setSecondSessionId(event.target.value)}
              />
            </div>
          )}
        </div>

        <label className="block space-y-1">
          <span className="font-medium text-main">{t('Attempt 2')}</span>
          <textarea
            className={`${fieldClass} w-full resize-y p-2.5`}
            rows={4}
            maxLength={BLIND_PICK_LIMITS.candidateText}
            value={secondText}
            placeholder={t('Paste the final deliverable from Attempt 2.')}
            onChange={(event) => setSecondText(event.target.value)}
          />
        </label>
      </div>

      <div className="flex justify-end">
        <Button size="sm" disabled={!canStart} onClick={submit}>
          {t('Start blind comparison')}
        </Button>
      </div>

      {history.length > 0 && (
        <div className="space-y-2 border-t border-line-control pt-3">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-secondary">
            <History aria-hidden className="size-3.5" />
            <span>{t('Previous comparisons')}</span>
          </div>
          <ul className="space-y-1.5">
            {history.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-left text-[12.5px] transition-colors hover:bg-state-hover"
                >
                  <span className="min-w-0 truncate text-main">
                    {item.promptSummary ?? t('Blind comparison')}
                  </span>
                  <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-secondary">
                    {statusBadge(item.status)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
