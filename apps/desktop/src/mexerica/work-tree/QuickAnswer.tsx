import clsx from 'clsx'
import { useState } from 'react'

import { DecisionBody } from '../../components/agent/panel/ChoiceCard'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentInputRequest } from '../../api/agent-types'

/** One question with a few options, answered in a narrow panel: a click, or words of their own. */
export function QuickAnswer({
  request,
  onAnswer,
  bare,
}: {
  bare?: boolean
  request: AgentInputRequest
  onAnswer: (answer: DecisionAnswer) => void
}) {
  const [text, setText] = useState('')
  const own = text.trim()

  return (
    <form
      className={clsx(
        'flex flex-col gap-2 text-[13px]',
        !bare && 'rounded-lg border border-main bg-surface p-3',
      )}
      onSubmit={(event) => {
        event.preventDefault()
        if (own) onAnswer({ text: own })
      }}
    >
      <p dir="auto" className="break-words font-semibold text-main">
        {request.question}
      </p>
      <DecisionBody text={request.body} />
      <div className="flex flex-wrap gap-1.5">
        {request.options?.map((option) => (
          <Button
            key={option}
            size="sm"
            variant="secondary"
            className="h-auto min-h-7 max-w-full whitespace-normal py-1 text-start"
            onClick={() => onAnswer({ choices: [option] })}
          >
            {option}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <InputGroup className="flex h-8 min-w-0 flex-1 items-center rounded-md border border-main bg-surface px-2.5">
          <InputGroupInput
            className="h-full text-[13px] text-main placeholder:text-tertiary"
            value={text}
            placeholder={t('Your answer')}
            aria-label={t('Your answer')}
            onChange={(event) => setText(event.target.value)}
          />
        </InputGroup>
        <Button type="submit" size="sm" variant="secondary" disabled={!own}>
          {t('Send')}
        </Button>
      </div>
    </form>
  )
}
