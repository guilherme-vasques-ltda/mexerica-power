// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check } from 'lucide-react'

import { t } from '../../../i18n'
import { RestoredDraft } from '../../../mexerica/question-drafts/RestoredDraft'
import { Button } from '../../ui/button'

import { AnswerField } from './AnswerField'
import {
  clickOptions,
  formAnswer,
  isAnswered,
  pickOption,
  replaceAt,
  toggleOther,
  unanswered,
} from './decisionFormModel'
import { QuestionChanged } from './QuestionChanged'
import { QuestionMarker } from './QuestionMarker'
import { useUnsentForm } from './useUnsentForm'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { UnsentPlace } from '../../../views/inbox/unsentAnswers'
import type { DecisionQuestion, QuestionState } from './decisionFormModel'
import type { ReactNode } from 'react'

type Props = {
  questions: readonly DecisionQuestion[]
  disabled: boolean
  /** It may be answered in words, with "Other…". */
  typeable: boolean
  /** The revision its question is at: once the Bot changes it, what was picked is no answer to it. */
  revision?: number
  unsent?: UnsentPlace
  /** Said in place of "Other…" when there is nothing to click. */
  hint?: ReactNode
  /** An option's shortcut tooltip, for a card answered by a click. */
  keyTitle?: (index: number) => string | undefined
  /** WAI-ARIA `aria-keyshortcuts` value (e.g. `Meta+Alt+1` or `1`) for a click option. */
  keyAria?: (index: number) => string | undefined
  onSubmit: (answer: DecisionAnswer) => void
  /** A card answered by a click: its "Other…" field opened or closed. */
  onTyping?: (open: boolean) => void
  /** "Other…" may be dictated, as the Inbox, which has no composer, lets it be. */
  voiceTeamId?: string
  /** A card answered by a click: another field took the words' place, as Dismiss's reason. */
  closesWords?: boolean
  children?: ReactNode
}

type FormProps = Omit<Props, 'onSubmit'> & ReturnType<typeof useUnsentForm>

/** A question card's options as vertical numbered rows (`OPTION_ROW`) with `PILL` actions below. */
export function DecisionOptions(props: Props) {
  const form = useUnsentForm(props)

  return clickOptions(props.questions) ? (
    <ClickRow {...props} {...form} question={props.questions[0]} />
  ) : (
    <Form {...props} {...form} />
  )
}

/** One question with one answer: a click on an option answers it, "Other…" opens a field with its own Send. */
function ClickRow({
  question: q,
  disabled,
  typeable,
  box,
  restored,
  discard,
  changed,
  setDictating,
  asked,
  first,
  states,
  setStates,
  hint,
  keyTitle,
  keyAria,
  onSubmit,
  onTyping,
  voiceTeamId,
  closesWords = false,
  children,
}: FormProps & { question: DecisionQuestion }) {
  const state = states[0]
  const setState = (next: QuestionState) => setStates([next])
  // Put away while another field takes the words' place, and back as it was after.
  const open = state.other && !closesWords
  const toggleField = (value: boolean) => {
    setState({ ...state, other: value })
    onTyping?.(value)
  }
  const hasSecondary = typeable || (q.options.length === 0 && Boolean(hint)) || Boolean(children)

  return (
    <div ref={box} className="flex flex-col gap-3 pt-3 first:pt-0">
      {changed && <QuestionChanged />}
      {restored && <RestoredDraft discard={discard} />}
      <fieldset className="flex flex-col gap-2">
        {q.options.length > 0 && (
          <div role="group" className="flex flex-col gap-1.5">
            {q.options.map((option, at) => (
              <Button
                key={option}
                variant="secondary"
                size="sm"
                disabled={disabled}
                className={OPTION_ROW}
                title={keyTitle?.(at)}
                aria-keyshortcuts={keyAria?.(at)}
                onClick={() => onSubmit({ choices: [option] })}
              >
                {at < 9 && (
                  <span aria-hidden className={OPTION_INDEX}>
                    {at + 1}
                  </span>
                )}
                <span className="min-w-0 flex-1 text-left">{option}</span>
              </Button>
            ))}
          </div>
        )}
        {hasSecondary && (
          <div className="flex flex-wrap items-center gap-2">
            {typeable ? (
              <Button
                variant="secondary"
                size="sm"
                className={clsx(PILL, open && '!bg-state-hover')}
                aria-expanded={open}
                onClick={() => toggleField(!open)}
              >
                {q.options.length === 0 ? t('Reply…') : t('Other…')}
              </Button>
            ) : (
              q.options.length === 0 && hint
            )}
            {children}
          </div>
        )}
        {open && typeable && (
          <div data-card-answer-field>
            <AnswerField
              text={state.words}
              onText={(words) => setState({ ...state, words })}
              onSend={(text) => onSubmit({ text }, [{ ...state, words: text }])}
              onClose={() => toggleField(false)}
              // Words that come back leave the caret where it is.
              autoFocus={states !== first}
              asked={asked}
              onDictating={(on) => setDictating(on ? 0 : undefined)}
              voiceTeamId={voiceTeamId}
            />
          </div>
        )}
      </fieldset>
    </div>
  )
}

/** A multi-select, or several questions: picked, then sent with the footer's one Send. */
function Form(props: FormProps) {
  const { questions, disabled, typeable, hint, onSubmit, voiceTeamId, children } = props
  const { box, changed, restored, discard, setDictating, asked, first, states, setStates } = props
  const update = (index: number, state: QuestionState) => setStates(replaceAt(states, index, state))
  const left = unanswered(states)
  const several = questions.length > 1
  // Return in a field sends the card once every question is answered, and does nothing before.
  const send = (next: QuestionState[]) => {
    if (unanswered(next) === 0) onSubmit(formAnswer(next), next)
  }

  return (
    <div ref={box} className="flex flex-col gap-3.5 pt-3 first:pt-0">
      {changed && <QuestionChanged />}
      {restored && <RestoredDraft discard={discard} />}
      {questions.map((q, index) => {
        const state = states[index] ?? { picked: [], other: false, words: '' }
        const reply = q.options.length === 0
        const role = q.multiSelect ? 'checkbox' : 'radio'

        return (
          <fieldset key={index} className="flex flex-col gap-2">
            {several && (
              <legend className="mb-2 flex w-full items-start gap-2.5">
                <QuestionMarker number={index + 1} answered={isAnswered(state)} />
                <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-main">
                  {q.question}
                </span>
                {q.multiSelect && (
                  <span className="shrink-0 text-[13px] leading-5 text-tertiary">
                    {t('Choose any')}
                  </span>
                )}
              </legend>
            )}
            <div className="flex flex-col gap-1.5">
              {q.options.map((option) => (
                <Pick
                  key={option}
                  role={role}
                  on={state.picked.includes(option)}
                  disabled={disabled}
                  onClick={() => update(index, pickOption(state, option, q.multiSelect))}
                >
                  {option}
                </Pick>
              ))}
              {/* With nothing to pick, the question is its field alone. */}
              {typeable && !reply && (
                <Pick
                  on={state.other}
                  disabled={disabled}
                  onClick={() => update(index, toggleOther(state))}
                >
                  {state.other ? t('Other') : t('Other…')}
                </Pick>
              )}
              {!typeable && reply && hint}
            </div>
            {state.other && typeable && (
              <div data-card-answer-field>
                <AnswerField
                  text={state.words}
                  onText={(words) => update(index, { ...state, words })}
                  onSend={(words) => send(replaceAt(states, index, { ...state, words }))}
                  onClose={() => !reply && update(index, toggleOther(state))}
                  action={null}
                  // A field shown from the start leaves the caret where it is.
                  autoFocus={states !== first}
                  asked={asked}
                  onDictating={(on) => setDictating(on ? index : undefined)}
                  voiceTeamId={voiceTeamId}
                />
              </div>
            )}
          </fieldset>
        )
      })}
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <Button
          size="sm"
          // Sunken with a hairline, in muted text, until it can send.
          className="ml-auto h-8 px-3 disabled:!shadow-[0_0_0_1px_rgb(var(--color-line-control))]"
          disabled={disabled || left > 0}
          onClick={() => send(states)}
        >
          {left > 0 ? t('Answer {n} more', { n: left }) : t('Send')}
        </Button>
      </div>
    </div>
  )
}

const OPTION_INDEX =
  'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded border border-line-control bg-surface-muted px-1 text-[11px] font-medium leading-none tabular-nums text-tertiary'

/** Full-width option row; `!` overrides Button's later `h-8`/`whitespace-nowrap`. */
export const OPTION_ROW =
  'w-full justify-start !h-auto min-h-8 min-w-0 max-w-full gap-2 !whitespace-normal [overflow-wrap:anywhere] rounded-lg px-2.5 py-1.5 text-left text-[13px] font-normal'

/** Secondary action pill; `!` overrides Button's later `h-8`/`whitespace-nowrap`. */
export const PILL =
  '!h-auto min-h-8 min-w-0 max-w-full gap-1.5 !whitespace-normal [overflow-wrap:anywhere] rounded-[10px] px-3 py-1.5 text-left text-[13px] font-normal'

/** An option of a form, or its "Other" (no role: it opens a field), a check once picked. */
function Pick({
  role,
  on,
  disabled,
  onClick,
  children,
}: {
  role?: 'checkbox' | 'radio'
  on: boolean
  disabled: boolean
  onClick: () => void
  children: string
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={disabled}
      role={role}
      aria-checked={role && on}
      aria-expanded={role ? undefined : on}
      className={clsx(OPTION_ROW, on && '!bg-state-selected')}
      onClick={onClick}
    >
      {on && <Check aria-hidden className="size-3.5 shrink-0" />}
      <span className="min-w-0 flex-1 text-left">{children}</span>
    </Button>
  )
}
