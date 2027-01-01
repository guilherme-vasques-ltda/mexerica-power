// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../../i18n'
import { useAnswerFiles } from '../../../mexerica/decision-answer-files/useAnswerFiles'
import { detailOf } from '../../../mexerica/option-images/model'
import { OptionText } from '../../../mexerica/option-images/OptionText'
import { RestoredDraft } from '../../../mexerica/question-drafts/RestoredDraft'
import { Button } from '../../ui/button'

import { AnswerField } from './AnswerField'

import { clickOptions } from './decisionFormModel'
import { DecisionQuestionForm } from './DecisionQuestionForm'
import { QuestionChanged } from './QuestionChanged'
import { useUnsentForm } from './useUnsentForm'

import type { AnswerFilesPlace } from '../../../mexerica/decision-answer-files/useAnswerFiles'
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
  files?: AnswerFilesPlace
}

export type DecisionFormProps = Omit<Props, 'onSubmit'> & ReturnType<typeof useUnsentForm>

/** A question card's options as vertical numbered rows (`OPTION_ROW`) with `PILL` actions below. */
export function DecisionOptions(props: Props) {
  const upload = useAnswerFiles(
    props.typeable && !props.disabled ? props.files : undefined,
    props.questions,
  )
  const form = useUnsentForm({ ...props, carriedFiles: upload.carried })
  const singleFreeAnswerWithFiles = upload.available && props.questions[0]?.options.length === 0

  return clickOptions(props.questions) && !singleFreeAnswerWithFiles ? (
    <ClickRow {...props} {...form} question={props.questions[0]} />
  ) : (
    <DecisionQuestionForm {...props} {...form} upload={upload} />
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
  review,
  fieldOf,
  slots,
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
}: DecisionFormProps & { question: DecisionQuestion }) {
  const state = states[0]
  const setState = (next: QuestionState) => setStates([next], 0)
  // Put away while another field takes the words' place, and back as it was after.
  const open = state.other && !closesWords
  const toggleField = (value: boolean) => {
    setState({ ...state, other: value })
    onTyping?.(value)
  }
  const hasSecondary = typeable || (q.options.length === 0 && Boolean(hint)) || Boolean(children)

  return (
    <div ref={box} className="flex flex-col gap-3 pt-3 first:pt-0">
      {(changed || review[0]) && <QuestionChanged />}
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
                <OptionText option={option} detail={detailOf(q.optionDetails, option)} />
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
              key={slots[0]}
              text={state.words}
              onText={(words, earlier) =>
                setStates([{ ...state, words }], 0, earlier ? 'earlier' : 'words')
              }
              onSend={(text) => onSubmit({ text }, [{ ...state, words: text }])}
              onClose={() => toggleField(false)}
              // Words that come back leave the caret where it is.
              autoFocus={states !== first}
              {...fieldOf(0)}
              voiceTeamId={voiceTeamId}
            />
          </div>
        )}
      </fieldset>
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
