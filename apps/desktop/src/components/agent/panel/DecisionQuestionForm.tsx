// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check } from 'lucide-react'
import { Fragment } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { AnswerFilesRow } from '../../../mexerica/decision-answer-files/AnswerFilesRow'
import { detailOf } from '../../../mexerica/option-images/model'
import { OptionPicture } from '../../../mexerica/option-images/OptionPicture'
import { OptionText } from '../../../mexerica/option-images/OptionText'
import { RestoredDraft } from '../../../mexerica/question-drafts/RestoredDraft'
import { QuestionSection } from '../../../mexerica/step-questions/QuestionSection'
import { stepsThrough, useSteps } from '../../../mexerica/step-questions/useSteps'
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

import type { OptionDetail } from '../../../mexerica/option-images/model'
import type { AnswerFiles } from '../../../mexerica/decision-answer-files/useAnswerFiles'
import type { ReviewAction } from '../../../mexerica/question-drafts/review'
import type { DecisionFormProps } from './DecisionOptions'
import type { QuestionState } from './decisionFormModel'
import type { ReactNode } from 'react'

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
    takes,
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
  const stepped = stepsThrough(questions) && upload.files.length === 0
  const steps = useSteps(
    box,
    slots,
    fieldOf(0).asked.times,
    (index) => !answered(states[index], index),
  )
  const advance = (from: number, next: QuestionState[]) =>
    steps.advance(from, (index) => !answered(next[index], index))
  // Return in a field sends the card once every question is answered, and does nothing before.
  // It also waits for words still being dictated, save those of the take that sends it (`from`).
  const send = (next: QuestionState[], from?: string) => {
    if (disabled || takes.some((slot) => slot !== from) || !next.every(answered)) return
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
            steps.restart()
          }}
        />
      )}
      {questions.map((q, index) => {
        const state = states[index] ?? { picked: [], other: false, words: '' }
        const reply = q.options.length === 0
        const role = q.multiSelect ? 'checkbox' : 'radio'

        // A question to read again is never put away.
        const forced = review[index] === 'notice' || needsReview(state, index)

        return (
          <QuestionSection
            key={slots[index]}
            number={index + 1}
            question={q.question}
            answered={answered(state, index)}
            titled={several}
            note={q.multiSelect ? t('Choose any') : undefined}
            steps={
              stepped
                ? {
                    open: forced || steps.isOpen(index),
                    summary: state.other
                      ? stripPhotoMarkers(state.words).trim()
                      : state.picked.join(', '),
                    onOpen: (open) => (open ? steps.open(index) : steps.close()),
                  }
                : undefined
            }
          >
            {forced && <QuestionChanged />}
            <div className="flex flex-col gap-1.5">
              {q.options.map((option) => {
                const detail = detailOf(q.optionDetails, option)
                const pick = (thumbnail?: ReactNode) => (
                  <Pick
                    role={role}
                    on={state.picked.includes(option)}
                    disabled={disabled}
                    detail={detail}
                    thumbnail={thumbnail}
                    onClick={() => {
                      const picked = pickOption(state, option, q.multiSelect)

                      update(index, picked, 'option')
                      if (stepped && picked.picked.length)
                        advance(index, replaceAt(states, index, picked))
                    }}
                  >
                    {option}
                  </Pick>
                )

                return detail?.image ? (
                  <OptionPicture key={option} option={option} image={detail.image}>
                    {pick}
                  </OptionPicture>
                ) : (
                  <Fragment key={option}>{pick()}</Fragment>
                )
              })}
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
                  onSend={(words) => {
                    const next = replaceAt(states, index, { ...state, words })
                    const onward = stepped && steps.isOpen(index) && answered(next[index], index)

                    if (onward && !next.every(answered)) advance(index, next)
                    else send(next, slots[index])
                  }}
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
          </QuestionSection>
        )
      })}
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <Button
          size="sm"
          data-step-send=""
          // Sunken with a hairline, in muted text, until it can send.
          className="ml-auto h-8 px-3 disabled:!shadow-[0_0_0_1px_rgb(var(--color-line-control))]"
          disabled={disabled || left > 0 || takes.length > 0}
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
  detail,
  thumbnail,
  children,
}: {
  role?: 'checkbox' | 'radio'
  on: boolean
  disabled: boolean
  onClick: () => void
  detail?: OptionDetail
  thumbnail?: ReactNode
  children: ReactNode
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
      {thumbnail}
      {on && <Check aria-hidden className="size-3.5 shrink-0" />}
      <OptionText option={children} detail={detail} />
    </Button>
  )
}
