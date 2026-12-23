import { Scissors } from 'lucide-react'
import { useContext, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ContinueReplyContext } from './continueReply'

import type { TurnInterruptedPart } from '../../components/agent/panel/parts'

/** Under a reply the model cut at its length limit: a quiet line, and Continue on the latest one. */
export function CutReplyLine({ part }: { part: TurnInterruptedPart }) {
  const context = useContext(ContinueReplyContext)
  const next = context?.partId === part.id ? context : undefined
  const sent = useRef(false)

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-tertiary">
      <Scissors aria-hidden className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-32 flex-1">{part.message}</span>
      {next && (
        <Button
          size="xs"
          variant="secondary"
          onClick={() => {
            if (sent.current) return
            sent.current = next.send() !== false
          }}
        >
          {t('Continue')}
        </Button>
      )}
    </div>
  )
}
