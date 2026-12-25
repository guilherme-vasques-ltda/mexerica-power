import { Lock } from 'lucide-react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'

import type { CardAnswerState } from './replyTarget'
import type { useSavedReply } from './useSavedReply'

/** A saved or closed secret request: one line, no field, and the reply to send again if it was refused. */
export function SecretDone({
  toolCallId,
  name,
  saved,
  state,
  refused,
}: {
  toolCallId: string
  name: string
  /** Where the secret was saved; absent for a request closed without it. */
  saved?: string
  state: CardAnswerState
  refused?: ReturnType<typeof useSavedReply>['refused']
}) {
  return (
    <div data-tool-call-id={toolCallId} className="text-[12px] text-tertiary">
      <Lock className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden />
      <span className="mr-1.5 font-mono">{name}</span>
      {saved ?? t('This request is closed. Ask for the secret again in the chat.')}
      {refused && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span role="alert" className="text-status-danger">
            {t('Your message was not sent. Send it again.')}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={refused.sending || state !== 'open'}
            onClick={refused.sendAgain}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
    </div>
  )
}
