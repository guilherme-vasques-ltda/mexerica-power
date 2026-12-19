// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useMemo } from 'react'

import { t } from '../../../i18n'

import { StoredApproval } from './StoredApproval'
import { DecisionToolPart } from './ConnectCard'
import { ConnectCardContext } from './connectCardContext'
import { openQuestionParts } from './openQuestionParts'

import type { Tab } from './model'

/**
 * The conversation's open questions, drawn under its own transcript from the
 * request record the Inbox reads. A stored step usually draws the card itself;
 * when the runtime kept none, or kept one the transcript cannot read, this is
 * what keeps the question answerable in its own conversation instead of leaving
 * it open in the Inbox alone.
 */
export function OpenQuestionCards({ tab, now }: { tab: Tab; now: number }) {
  const open = useContext(ConnectCardContext)?.openQuestions
  const cards = useMemo(() => openQuestionParts(tab.messages, open), [tab.messages, open])

  const toolIds = useMemo(
    () =>
      new Set(
        tab.messages.flatMap((message) =>
          message.parts.flatMap((part) => (part.type === 'tool' ? [part.toolCallId] : [])),
        ),
      ),
    [tab.messages],
  )
  const late = tab.approvalCards?.filter(
    (card) => card.status === 'timed_out' && card.canAnswer && !toolIds.has(card.toolCallId),
  )

  if (cards.length === 0 && !late?.length) return null
  // Open questions accept replies through the server queue, even while the
  // runtime is busy or offline. Only the viewer's permission gates the card.
  const canReply = !tab.readOnly

  return (
    <div className="flex flex-col gap-2.5">
      {late?.map((card) => (
        <div key={card.waitId} className="text-[12.5px] text-main">
          {t('Authorization required')}
          <StoredApproval card={card} />
        </div>
      ))}
      {cards.map((part) => (
        <DecisionToolPart key={part.toolCallId} part={part} now={now} canReply={canReply} />
      ))}
    </div>
  )
}
