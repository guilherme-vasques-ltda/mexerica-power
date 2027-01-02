// "I don't understand" on a question card (MEP-1740). It asks the Bot to say the question in other
// words and nothing else: the card keeps its options and stays open, whatever comes back.
import { CircleHelp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { AgentInputRequest } from '../../api/agent-input-request'

// A tap the server took shows as on its way until a listing says so itself, this long at most.
const ASKED_HOLD_MS = 60_000

/**
 * Under what the Bot wrote and apart from the answers: the button, then what it brings. Nothing for
 * a request without `explain`: a server that cannot explain it, or a card with its own way to answer.
 */
export function QuestionExplain({
  explain,
  onAsk,
  teamId,
}: {
  explain: AgentInputRequest['explain']
  /** False when it could not be asked. */
  onAsk: () => Promise<boolean>
  teamId?: string
}) {
  const now = explain && `${explain.status}:${explain.text ?? ''}`
  const [asked, setAsked] = useState<string>()
  const sending = useRef(false)

  if (asked !== undefined && asked !== now) setAsked(undefined)

  useEffect(() => {
    if (asked === undefined) return
    const timer = setTimeout(() => setAsked(undefined), ASKED_HOLD_MS)

    return () => clearTimeout(timer)
  }, [asked])

  if (!explain) return null
  const pending = explain.status === 'pending' || asked !== undefined
  const ask = () => {
    if (sending.current) return
    sending.current = true
    setAsked(now)
    void onAsk().then((ok) => {
      sending.current = false
      if (!ok) setAsked(undefined)
    })
  }

  return (
    <div data-question-explain className="flex flex-col items-start gap-1.5 pt-2">
      <div role="status" className="flex w-full flex-col gap-1.5">
        {explain.text && (
          <div className="flex flex-col gap-1 rounded-lg bg-surface-sunken px-3 py-2.5">
            <span className="text-[12px] font-medium text-secondary">{t('In other words')}</span>
            <MessageResponse
              className="selectable text-[13.5px] leading-[22px] text-main"
              streaming={false}
              teamId={teamId}
            >
              {explain.text}
            </MessageResponse>
          </div>
        )}
        {pending && (
          <span className="text-[12.5px] text-secondary">
            {t('Explaining it another way. The question stays open.')}
          </span>
        )}
      </div>
      {/* The button's place is kept while it is away, so a second tap never lands on an answer. */}
      {!pending && explain.status === 'available' ? (
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5 px-2" onClick={ask}>
          <CircleHelp aria-hidden className="size-3.5" />
          {t("I don't understand")}
        </Button>
      ) : (
        <div aria-hidden className="h-8" />
      )}
    </div>
  )
}
