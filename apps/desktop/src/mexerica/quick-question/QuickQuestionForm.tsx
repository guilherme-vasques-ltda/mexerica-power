import { useEffect, useId, useRef, useState } from 'react'

import type { QuickQuestionAnswer } from '../../../shared/mexerica/quick-question.ts'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'

import { chosen, choicesOf, readChoice, writeChoice } from './choice.ts'
import { FurtherPreview } from './FurtherPreview'
import { QuickQuestionResearch } from './QuickQuestionResearch'
import { QuickQuestionResult } from './QuickQuestionResult'
import {
  askQuickQuestion,
  cancelQuickQuestion,
  newQuickQuestion,
  quickQuestionScope,
  updateQuickQuestion,
  useQuickQuestionState,
} from './store.ts'
import { useEscapeCancels } from './useEscapeCancels.ts'

import type { QuickQuestionOffer } from '../../../shared/mexerica/quick-question.ts'

export function QuickQuestionForm({
  teamId,
  userId,
  offer,
  pane,
  onOpenSettings,
  onClose,
}: {
  teamId: string
  userId: string
  pane?: string
  offer: QuickQuestionOffer
  onOpenSettings: (section: string) => void
  onClose?: () => void
}) {
  const scope = quickQuestionScope(teamId, userId)
  const { draft, search, turn, pending, failure } = useQuickQuestionState(scope)
  const [picked, setPicked] = useState(readChoice)
  const [further, setFurther] = useState<{
    question: string
    answer: QuickQuestionAnswer
    excerpt: string
  }>()
  const choices = choicesOf(offer.connections)
  const choice = chosen(choices, picked)
  const form = useRef<HTMLFormElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const returnFocus = useRef(false)
  const fieldId = useId()
  const searching = offer.research.ready && search
  const focus = () => field.current?.focus({ preventScroll: true })

  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [pending, turn])
  useEffect(() => {
    if (further || !returnFocus.current) return
    returnFocus.current = false
    document.querySelector<HTMLButtonElement>('[data-take-further]')?.focus({ preventScroll: true })
  }, [further])

  const cancel = () => {
    cancelQuickQuestion(scope)
    focus()
  }

  useEscapeCancels(form, pending ? cancel : undefined)

  const ask = (withSearch: boolean) => {
    const request = {
      teamId,
      runtimeId: choice.runtimeId,
      ...(choice.model ? { model: choice.model } : {}),
      locale,
      search: withSearch,
    }

    void askQuickQuestion(scope, request, pane)
  }

  if (further)
    return (
      <FurtherPreview
        teamId={teamId}
        userId={userId}
        question={further.question}
        answer={further.answer}
        initialExcerpt={further.excerpt}
        onBack={() => {
          returnFocus.current = true
          setFurther(undefined)
        }}
        onLeft={onClose}
      />
    )

  return (
    <form
      ref={form}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        ask(searching)
      }}
    >
      <QuickQuestionResult
        turn={turn}
        pending={pending}
        onFurther={
          pending || !turn
            ? undefined
            : (excerpt) => setFurther({ question: turn.question, answer: turn.answer, excerpt })
        }
      />
      <label htmlFor={fieldId} className="-mb-2 text-main">
        {turn ? t('Follow-up question') : t('Your question')}
      </label>
      <textarea
        id={fieldId}
        ref={field}
        dir="auto"
        rows={3}
        maxLength={2000}
        value={draft}
        readOnly={Boolean(pending)}
        onChange={(event) =>
          updateQuickQuestion(scope, { draft: event.target.value, failure: undefined })
        }
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey) return
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          ask(searching)
        }}
        className="min-w-0 resize-y rounded-lg border border-line-control bg-surface-sunken p-2 text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      />
      <AppSelect
        ariaLabel={t('AI and model')}
        size="sm"
        disabled={Boolean(pending)}
        value={choice.value}
        options={choices.map(({ value, label }) => ({ value, label }))}
        onValueChange={(value) => {
          writeChoice(value)
          setPicked(value)
        }}
      />
      <QuickQuestionResearch
        research={offer.research}
        checked={search}
        disabled={Boolean(pending)}
        onChange={(next) => updateQuickQuestion(scope, { search: next })}
        onOpenSettings={onOpenSettings}
      />
      <p className="text-xs text-secondary">
        {searching
          ? t('Your question goes to your AI and to the research service. Nothing is saved.')
          : t('Your question goes to your AI. Nothing is saved.')}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {pending ? (
          <Button type="button" variant="secondary" onClick={cancel}>
            {t('Cancel')}
          </Button>
        ) : (
          <>
            {(turn || failure) && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  newQuickQuestion(scope)
                  focus()
                }}
              >
                {t('New question')}
              </Button>
            )}
            {failure?.search && failure.code?.startsWith('research_') && (
              <Button type="button" variant="secondary" onClick={() => ask(false)}>
                {t('Answer without research')}
              </Button>
            )}
            {failure ? (
              <Button type="button" onClick={() => ask(failure.search && offer.research.ready)}>
                {t('Try again')}
              </Button>
            ) : (
              <Button type="submit" disabled={!draft.trim()}>
                {t('Send')}
              </Button>
            )}
          </>
        )}
      </div>
    </form>
  )
}
