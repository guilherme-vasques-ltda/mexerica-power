// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check } from 'lucide-react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { AnswerFilesRow } from '../../../mexerica/decision-answer-files/AnswerFilesRow'
import { RestoredDraft } from '../../../mexerica/question-drafts/RestoredDraft'
import {
  ANSWER_TEXT_LIMIT,
  stripPhotoMarkers,
} from '../../../mexerica/decision-answer-files/photoText'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

import { AnswerField } from './AnswerField'
import { OPTION_ROW } from './DecisionOptions'
import { formAnswer, isAnswered, pickOption, replaceAt, toggleOther } from './decisionFormModel'
import { QuestionChanged } from './QuestionChanged'
import { QuestionMarker } from './QuestionMarker'

import type { AnswerFiles } from '../../../mexerica/decision-answer-files/useAnswerFiles'
import type { ReviewAction } from '../../../mexerica/question-drafts/review'
import type { DecisionFormProps } from './DecisionOptions'
import type { QuestionState } from './decisionFormModel'

/** A multi-select, or several questions: picked, then sent with the footer's one Send. */
export function DecisionQuestionForm(props: DecisionFormProps & { upload: AnswerFiles }) {
  const { questions, disabled, typeable, hint, onSubmit, voiceTeamId, children, upload } = props
  const {
    box,
    changed,
    restored,
    discard,
    fieldOf,
    slots,
    first,
    states: values,
    setStates,
    review,
  } = props
  const states = values.map((state, index) =>
    upload.available && !questions[index]?.options.length ? { ...state, other: true } : state,
  )
  const update = useStableCallback((index: number, state: QuestionState, action?: ReviewAction) =>
    setStates(replaceAt(states, index, state), index, action),
  )
  const needsReview = (state: QuestionState, index: number) =>
    state.other && review[index] === 'confirm'
  const answered = (state: QuestionState, index: number) =>
    !needsReview(state, index) &&
    !upload.missing(index) &&
    (isAnswered({ ...state, words: stripPhotoMarkers(state.words) }) || upload.isAnswered(index))
  const left = states.filter((state, index) => !answered(state, index)).length
  const several = questions.length > 1
  // Return in a field sends the card once every question is answered, and does nothing before.
  const send = (next: QuestionState[]) => {
    if (disabled || !next.every(answered)) return
    const plain = next.map((state) => ({ ...state, words: stripPhotoMarkers(state.words) }))
    const answer = upload.withFiles(formAnswer(plain), next, questions)

    if (!answer) return
    const tooLong = (answer.questions ?? [answer]).find(
      (item) => (item.text?.length ?? 0) > ANSWER_TEXT_LIMIT,
    )

    if (tooLong?.text) {
      toast.error(
        t('From here on, the text is over the limit and can’t be saved. Shorten it.'),
        t('{count} of {max} characters', { count: tooLong.text.length, max: ANSWER_TEXT_LIMIT }),
      )

      return
    }
    upload.holdForSend()
    onSubmit(answer, next)
  }

  return (
    <div ref={box} className="flex flex-col gap-3.5 pt-3 first:pt-0">
      {changed && !review.some(Boolean) && <QuestionChanged />}
      {(restored || upload.restored) && (
        <RestoredDraft
          discard={() => {
            upload.discard()
            discard()
          }}
        />
      )}
      {questions.map((q, index) => {
        const state = states[index] ?? { picked: [], other: false, words: '' }
        const reply = q.options.length === 0
        const role = q.multiSelect ? 'checkbox' : 'radio'

        return (
          <fieldset key={slots[index]} className="flex flex-col gap-2">
            {several && (
              <legend className="mb-2 flex w-full items-start gap-2.5">
                <QuestionMarker number={index + 1} answered={answered(state, index)} />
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
            {(review[index] === 'notice' || needsReview(state, index)) && <QuestionChanged />}
            <div className="flex flex-col gap-1.5">
              {q.options.map((option) => (
                <Pick
                  key={option}
                  role={role}
                  on={state.picked.includes(option)}
                  disabled={disabled}
                  onClick={() => update(index, pickOption(state, option, q.multiSelect), 'option')}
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
                  photos={reply && upload.available ? { ...upload, index } : undefined}
                  text={state.words}
                  onText={(words, earlier) =>
                    update(index, { ...state, words }, earlier ? 'earlier' : 'words')
                  }
                  onSend={(words) => send(replaceAt(states, index, { ...state, words }))}
                  onClose={() => !reply && update(index, toggleOther(state))}
                  action={null}
                  optional={reply && upload.isAnswered(index)}
                  // A field shown from the start leaves the caret where it is.
                  autoFocus={values !== first}
                  {...fieldOf(index)}
                  voiceTeamId={voiceTeamId}
                />
                {reply && <AnswerFilesRow index={index} upload={upload} text={state.words} />}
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
