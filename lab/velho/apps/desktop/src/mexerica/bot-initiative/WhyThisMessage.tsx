import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useSetBotInitiative } from './useBotInitiative'

import type { AgentMessageMetadata } from '../../api/agent-types'

function Why({ bot, name, reason }: { bot: string; name: string; reason: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const save = useSetBotInitiative(bot)

  return (
    <div className="mt-1 text-[11.5px] text-tertiary" data-bot-initiative>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="rounded underline outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        {t('Why did I get this?')}
      </button>
      {open && (
        <div id={id} className="mt-1 space-y-1 text-secondary">
          <p>{t('{name} started this conversation because you allowed it.', { name })}</p>
          <p dir="auto" className="break-words">
            {reason}
          </p>
          {save.isSuccess ? (
            <p role="status">{t('Turned off. You can turn it on again in the Bot settings.')}</p>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={save.isPending}
              focusableWhenDisabled
              onClick={() => save.mutate({ enabled: false })}
            >
              {t('Stop starting conversations')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Under a message a Bot started on its own (MEP-1769): why it came, and how to stop them. */
export function WhyThisMessage({ metadata }: { metadata?: AgentMessageMetadata }) {
  if (!metadata?.initiative) return null
  const { sender, initiative } = metadata

  return <Why bot={sender.id} name={sender.displayName} reason={initiative.reason} />
}
