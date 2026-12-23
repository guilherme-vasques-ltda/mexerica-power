// "I don't understand" on an approval card (MEP-1830). It brings the action in plain words and nothing
// else: the card keeps Approve and Deny and stays open, whatever comes back.
import { CircleHelp } from 'lucide-react'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ApprovalExplanation } from '../../api/agent-chat-types'

type State = {
  text?: string
  more: boolean
  pending?: boolean
  problem?: 'failed' | 'no_model'
}

/** Above the choices and apart from them. The card draws it only where the server offers it. */
export function ApprovalExplain({ onAsk }: { onAsk: () => Promise<ApprovalExplanation> }) {
  const [state, setState] = useState<State>({ more: true })
  const sending = useRef(false)

  const ask = async () => {
    if (sending.current) return
    sending.current = true
    setState(({ text, more }) => ({ text, more, pending: true }))
    try {
      const { text, more } = await onAsk()

      setState({ text, more })
    } catch (error) {
      const none = parseAtlasError(error).code === 'approval_explain_no_model'

      setState(({ text }) => ({ text, more: !none, problem: none ? 'no_model' : 'failed' }))
    } finally {
      sending.current = false
    }
  }

  return (
    <div data-approval-explain className="mt-2 flex flex-col items-start gap-1.5">
      <div role="status" className="flex w-full flex-col gap-1.5">
        {state.text && (
          <div className="flex flex-col gap-1 rounded-lg bg-surface-sunken px-3 py-2.5">
            <span className="text-[12px] font-medium text-secondary">{t('In other words')}</span>
            <p className="selectable whitespace-pre-line break-words text-[13.5px] leading-[22px] text-main">
              {state.text}
            </p>
            <span className="text-[12px] text-secondary">
              {t('Written by AI to explain the request. It decides nothing: the choice is yours.')}
            </span>
          </div>
        )}
        {state.pending && (
          <span className="text-[12.5px] text-secondary">
            {t('Explaining it another way. The request stays open.')}
          </span>
        )}
        {state.problem && (
          <span className="text-[12.5px] text-secondary">
            {state.problem === 'no_model'
              ? t('No connected AI can explain this right now.')
              : t('Could not ask for an explanation')}
          </span>
        )}
      </div>
      {/* The button's place is kept while it is away, so a second tap never lands on a choice. */}
      {!state.pending && state.more ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 gap-1.5 px-2"
          onClick={() => void ask()}
        >
          <CircleHelp aria-hidden className="size-3.5" />
          {t("I don't understand")}
        </Button>
      ) : (
        <div aria-hidden className="h-8" />
      )}
    </div>
  )
}
