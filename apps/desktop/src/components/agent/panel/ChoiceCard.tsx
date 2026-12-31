// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, X } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { answerFilesPlace } from '../../../mexerica/decision-answer-files/place'
import { comboText, isMac } from '../../../lib/platform'
import { ClosedOptions } from '../../../mexerica/option-images/ClosedOptions'
import { withRecordedDetails } from '../../../mexerica/option-images/model'
import { PocketCard } from '../../../mexerica/pocket/PocketCard'
import { PocketError } from '../../../mexerica/pocket/PocketFacts'
import { PocketLine } from '../../../mexerica/pocket/PocketLine'
import { PocketMore } from '../../../mexerica/pocket/PocketMore'
import { CardExplain } from '../../../mexerica/question-explain/CardExplain'
import { KeepAnswerSlot } from '../../../mexerica/saved-answers/KeepAnswer'
import { PushedFiles } from '../../channels/ChannelFiles'
import { Button } from '../../ui/button'
import { MessageResponse } from '../MessageResponse'

import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import {
  AnsweredInChatContext,
  ClosedOptionDetailsContext,
  DecisionAnswersContext,
} from './decisionAnswers'
import { clickOptions, formQuestions, ownBody } from './decisionFormModel'
import { DecisionOptions, PILL } from './DecisionOptions'
import { DecisionTitle } from './DecisionTitle'
import { DismissReason } from './DismissReason'
import { matchInputRequest } from './replyTarget'
import { SelectToAnswer } from './SelectToAnswer'
import { SnoozeAside } from './SnoozeAside'
import { useDecisionKeys } from './useDecisionKeys'
import { useDecisionSubmit as useSubmit } from './useDecisionSubmit'

import type { DecisionQuestion } from './decisionFormModel'
import type { CardAnswerState } from './replyTarget'

/**
 * A user decision other than a Connect card: heading with optional source, options
 * (or form for multi-select / several questions), "Other…", Snooze and Dismiss.
 */
export function ChoiceCard({
  toolCallId,
  requestId,
  category,
  question,
  body,
  options,
  multiSelect,
  questions,
  files,
  optionDetails,
  state,
  selectOnly,
}: {
  toolCallId: string
  requestId?: string
  category: string
  question: string
  /** What the agent wrote to decide from: context, findings, links, risks. */
  body?: string
  options: string[]
  multiSelect?: boolean
  /** Related questions answered together; `question` is their headline. */
  questions?: DecisionQuestion[]
  /** Files the agent attached to decide from. */
  files?: string[]
  /** Mexerica: more about the options, as the call had it. */
  optionDetails?: DecisionQuestion['optionDetails']
  /** Whether the viewer may answer this question now, and if not, why. */
  state: CardAnswerState
  /** Still open, and only selecting what it names answers it: no option or words, which the server refuses. */
  selectOnly?: boolean
}) {
  const ctx = useContext(ConnectCardContext)
  const conversation = useContext(CardConversationContext)
  const teamId = conversation?.teamId
  const recorded = useContext(DecisionAnswersContext).get(toolCallId)?.option
  const card = { toolCallId, ...(requestId && { requestId }), question, options }
  const { chosen, delivered, failed, submit } = useSubmit(ctx, card, recorded)
  const [dismissed, setDismissed] = useState<'no' | 'sending' | 'yes'>('no')
  // Dismiss asks for its optional reason first, in a field under the options.
  const [asking, setAsking] = useState(false)
  const answeredInChat = useContext(AnsweredInChatContext).has(requestId ?? toolCallId)
  const canAct = state === 'open' && !answeredInChat
  const interactive = Boolean(ctx?.answer) && canAct && !chosen && dismissed !== 'yes'
  const answers = interactive && !selectOnly
  // A credential takes words only beside its options, never as its value (#4029).
  const typeable = answers && (category !== 'credential' || options.length > 0)
  const open = ctx?.openQuestions ?? []
  const request = matchInputRequest(card, open)
  const closed = useContext(ClosedOptionDetailsContext).get(requestId ?? toolCallId)
  const form = withRecordedDetails(
    formQuestions({ question, options, multiSelect, questions, optionDetails }),
    request ?? closed,
  )
  const pictured = form.some((q) => q.optionDetails)
  // One question with one answer is answered by a click, so its keys choose.
  const clicked = clickOptions(form)
  const live = answers && form.some((q) => q.options.length > 0)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const choose = (option: string) => submit({ choices: [option] })
  const act = useDecisionKeys(cardRef, live, (key) => {
    // Picked options are sent with Send, so a key never answers them.
    const option = key.kind === 'option' ? clicked?.[key.index] : undefined

    if (option === undefined) return false

    return choose(option)
  })
  const asides = interactive && (
    <>
      {ctx?.snooze && <SnoozeAside ctx={ctx} card={card} />}
      {ctx?.dismiss && (
        <Button
          variant="secondary"
          size="sm"
          className={PILL}
          disabled={dismissed === 'sending'}
          onClick={() => setAsking((open) => !open)}
        >
          <X aria-hidden className="size-3.5" />
          {t('Dismiss')}
        </Button>
      )}
    </>
  )

  const about = {
    'data-tool-call-id': toolCallId,
    'data-decision-question': question,
    'data-decision-options': JSON.stringify(options),
  }
  const said = ownBody(body, questions)

  if (answeredInChat || chosen || dismissed === 'yes')
    return (
      <div {...about}>
        <PocketLine end={dismissed === 'yes' ? 'refused' : 'done'}>
          <span className="text-main">{question}</span>
          {' · '}
          {answeredInChat
            ? t('Answered in chat')
            : dismissed === 'yes'
              ? t('Dismissed. It carries on without an answer.')
              : recorded
                ? t('Answered: {answer}', { answer: recorded })
                : t('Answer sent')}
        </PocketLine>
        {(said || pictured) && (
          <PocketMore>
            <DecisionBody text={said} full />
            <ClosedOptions questions={form} chosen={recorded} />
          </PocketMore>
        )}
        {dismissed !== 'yes' && (
          <KeepAnswerSlot
            category={category}
            several={Boolean(questions)}
            requestId={requestId}
            question={question}
            body={body}
            options={options}
            sent={delivered}
            recorded={recorded}
          />
        )}
      </div>
    )

  return (
    <PocketCard
      ref={cardRef}
      data-decision-card={live ? '' : undefined}
      {...about}
      title={
        <DecisionTitle wrap source={ctx?.source}>
          {question}
        </DecisionTitle>
      }
      why={said && <DecisionBody text={said} full={ctx?.fullBody} />}
    >
      {answers && <CardExplain card={card} />}
      {files && teamId && (
        <div className="flex flex-col pb-3">
          <PushedFiles teamId={teamId} groupIds={files} />
        </div>
      )}
      {failed ? (
        <PocketError>{t('Could not send your answer')}</PocketError>
      ) : (
        <WhyNotOpen state={state} />
      )}
      {selectOnly ? (
        <SelectToAnswer>{asides}</SelectToAnswer>
      ) : (
        <DecisionOptions
          questions={form}
          disabled={!interactive}
          typeable={typeable}
          revision={request?.revision}
          files={answerFilesPlace(conversation, card, open)}
          unsent={ctx?.unsent?.(card)}
          hint={
            canAct && (
              <span className="text-[12px] text-tertiary">{t('Reply below to answer.')}</span>
            )
          }
          keyTitle={(index) => (index < 9 ? comboText(`mod+alt+${String(index + 1)}`) : undefined)}
          keyAria={(index) =>
            index < 9 ? `${isMac ? 'Meta' : 'Control'}+Alt+${String(index + 1)}` : undefined
          }
          onSubmit={(answer) => act(() => submit(answer))}
          onTyping={(open) => open && setAsking(false)}
          closesWords={asking}
        >
          {asides}
        </DecisionOptions>
      )}
      {asking && interactive && (
        <div className="pt-3">
          <DismissReason
            onDismiss={(reason) => {
              setDismissed('sending')
              void ctx?.dismiss?.(card, reason).then((ok) => setDismissed(ok ? 'yes' : 'no'))
            }}
            onClose={() => setAsking(false)}
          />
        </div>
      )}
    </PocketCard>
  )
}

/** Why a card can't be acted on in this state; nothing when it can be or is still loading. */
export function WhyNotOpen({ state, className }: { state: CardAnswerState; className?: string }) {
  const why = {
    open: null,
    loading: null,
    closed: t('This question is no longer open. It was answered elsewhere or withdrawn.'),
    offline: t('You can read this question here but not answer it.'),
  }[state]

  return why ? <div className={clsx('text-[12.5px] text-secondary', className)}>{why}</div> : null
}

/** Question markdown body: four lines clamped initially with a "Show more" toggle. */
export function DecisionBody({ text, full = false }: { text: string | undefined; full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(false)
  const [expanded, setExpanded] = useState(full)
  // A file the body cites is read with the team's access, as in a reply.
  const teamId = useContext(CardConversationContext)?.teamId

  // Measured whenever its size changes, so a card laid out while hidden still finds out.
  useEffect(() => {
    const el = ref.current

    if (!el || expanded) return
    const observer = new ResizeObserver(() => setCut(el.scrollHeight > el.clientHeight + 1))

    observer.observe(el)

    return () => observer.disconnect()
  }, [text, expanded])

  if (!text) return null

  return (
    <div className="flex flex-col gap-2 pt-0.5">
      <div ref={ref} className={clsx(!expanded && 'line-clamp-4')}>
        <MessageResponse
          className="selectable text-[13px] leading-[1.45] text-secondary"
          streaming={false}
          teamId={teamId}
        >
          {text}
        </MessageResponse>
      </div>
      {!full && (cut || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="flex h-[30px] items-center justify-center gap-1 rounded-lg bg-state-hover text-[12.5px] font-medium text-main"
        >
          {expanded ? t('Show less') : t('Show more')}
          <ChevronDown aria-hidden className={clsx('size-3.5', expanded && 'rotate-180')} />
        </button>
      )}
    </div>
  )
}
