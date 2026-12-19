import { CheckCircle2, Circle, ExternalLink, Scale } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { BLIND_PICK_CRITERIA, BLIND_PICK_LIMITS, emptyBlindPickChecks } from './contract'

import type {
  BlindPickChecks,
  BlindPickChoice,
  BlindPickCriterion,
  BlindPickOpenView,
  BlindPickRevealedView,
  BlindPickView,
  PickBlindOptionPayload,
} from './contract'

function criterionLabel(criterion: BlindPickCriterion): string {
  switch (criterion) {
    case 'complete':
      return t('Everything requested was delivered')
    case 'format':
      return t('Followed the exact requested format')
    case 'grounded':
      return t('Matches sources and attachments')
    case 'numbers':
      return t('Numbers reconcile across sections')
    case 'ready':
      return t('Opens and reads ready to use')
    case 'clean':
      return t('No drafts or unrequested placeholders')
  }
}

function optionTitle(optionId: 'A' | 'B'): string {
  return optionId === 'A' ? t('Option A') : t('Option B')
}

function outcomeLabel(view: BlindPickRevealedView): string {
  if (view.choice === 'A') return t('Option A won')
  if (view.choice === 'B') return t('Option B won')

  return t('Both discarded')
}

function OpenComparison({
  view,
  pending,
  onPick,
  onBack,
}: {
  view: BlindPickOpenView
  pending: boolean
  onPick: (input: PickBlindOptionPayload) => void
  onBack: () => void
}) {
  const [checks, setChecks] = useState<BlindPickChecks>(() => emptyBlindPickChecks())
  const [note, setNote] = useState('')

  const toggle = (criterion: BlindPickCriterion, next: boolean) => {
    setChecks((current) => ({ ...current, [criterion]: next }))
  }

  const decide = (choice: BlindPickChoice) => {
    const trimmed = note.trim()

    onPick({
      choice,
      checks,
      ...(trimmed ? { note: trimmed } : {}),
    })
  }

  return (
    <div className="space-y-4">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-lg border border-line-control bg-surface-muted p-3 text-[12.5px] leading-5 text-secondary"
      >
        <Scale aria-hidden className="mt-0.5 size-4 shrink-0 text-main" />
        <p>{t('Length and decorative formatting do not earn points.')}</p>
      </div>

      {view.promptSummary && (
        <p className="text-[12.5px] text-secondary break-words">{view.promptSummary}</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {view.options.map((option) => (
          <section
            key={option.optionId}
            aria-label={optionTitle(option.optionId)}
            className="flex min-w-0 flex-col rounded-lg border border-line-control bg-surface-sheet"
          >
            <header className="border-b border-line-control px-3 py-2 text-[12.5px] font-semibold text-main">
              {optionTitle(option.optionId)}
            </header>
            <div className="max-h-64 overflow-auto whitespace-pre-wrap break-words p-3 text-[12.5px] leading-5 text-main">
              {option.text}
            </div>
          </section>
        ))}
      </div>

      <div className="space-y-2 rounded-lg border border-line-control bg-surface-muted p-3">
        <p className="text-[12.5px] font-semibold text-main">
          {t('Review checklist for your chosen option (6 steps)')}
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {BLIND_PICK_CRITERIA.map((criterion) => (
            <li key={criterion}>
              <label className="flex cursor-pointer items-start gap-2 text-[12.5px] leading-5 text-main">
                <Checkbox
                  disabled={pending}
                  checked={checks[criterion]}
                  onCheckedChange={(checked) => toggle(criterion, checked)}
                  className="mt-0.5"
                />
                <span>{criterionLabel(criterion)}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      <label className="block space-y-1">
        <span className="font-medium text-main">{t('Decision note (optional)')}</span>
        <textarea
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={2}
          maxLength={BLIND_PICK_LIMITS.note}
          value={note}
          placeholder={t('Why this option won or why both were discarded.')}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-control pt-3">
        <Button size="sm" variant="ghost" className="mr-auto" disabled={pending} onClick={onBack}>
          {t('Back to setup')}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => decide('neither')}>
          {t('Discard both')}
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide('A')}>
          {t('Choose Option A')}
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide('B')}>
          {t('Choose Option B')}
        </Button>
      </div>
    </div>
  )
}

function RevealedComparison({
  view,
  onNew,
  onOpenSession,
}: {
  view: BlindPickRevealedView
  onNew: () => void
  onOpenSession?: (sessionId: string) => void
}) {
  return (
    <div className="space-y-4">
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-control bg-surface-muted px-3 py-2.5"
      >
        <p className="font-semibold text-main">{outcomeLabel(view)}</p>
        {view.promptSummary && (
          <p className="text-[12px] text-secondary break-words">{view.promptSummary}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {view.options.map((option) => {
          const isWinner = view.choice === option.optionId

          return (
            <section
              key={option.optionId}
              className="flex min-w-0 flex-col rounded-lg border border-line-control bg-surface-sheet"
            >
              <header className="flex items-center justify-between gap-2 border-b border-line-control px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-main">
                    {optionTitle(option.optionId)}
                  </p>
                  <p className="truncate text-[12px] text-secondary">{option.label}</p>
                </div>
                {isWinner && (
                  <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-main">
                    {t('Winner|blindPick')}
                  </span>
                )}
              </header>
              <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words p-3 text-[12.5px] leading-5 text-main">
                {option.text}
              </div>
            </section>
          )
        })}
      </div>

      <div className="space-y-2 rounded-lg border border-line-control bg-surface-muted p-3">
        <p className="text-[12.5px] font-semibold text-main">
          {t('Review checklist for your chosen option (6 steps)')}
        </p>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {BLIND_PICK_CRITERIA.map((criterion) => {
            const passed = view.checks[criterion]
            const Icon = passed ? CheckCircle2 : Circle

            return (
              <li
                key={criterion}
                className="flex items-start gap-2 text-[12.5px] leading-5 text-main"
              >
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-secondary" />
                <span>{criterionLabel(criterion)}</span>
              </li>
            )
          })}
        </ul>
        {view.note && (
          <p className="border-t border-line-control pt-2 text-[12.5px] text-secondary whitespace-pre-wrap break-words">
            {view.note}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-control pt-3">
        <Button size="sm" variant="secondary" onClick={onNew}>
          {t('New comparison')}
        </Button>
        {view.winnerSessionId && onOpenSession && (
          <Button
            size="sm"
            onClick={() => {
              if (view.winnerSessionId) onOpenSession(view.winnerSessionId)
            }}
          >
            <ExternalLink className="size-3.5" />
            {t('Open winning task')}
          </Button>
        )}
      </div>
    </div>
  )
}

export function BlindPickCompare({
  view,
  pending,
  onPick,
  onBack,
  onOpenSession,
}: {
  view: BlindPickView
  pending: boolean
  onPick: (input: PickBlindOptionPayload) => void
  onBack: () => void
  onOpenSession?: (sessionId: string) => void
}) {
  if (view.status === 'open') {
    return <OpenComparison view={view} pending={pending} onPick={onPick} onBack={onBack} />
  }

  return <RevealedComparison view={view} onNew={onBack} onOpenSession={onOpenSession} />
}
