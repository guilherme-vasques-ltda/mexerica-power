import { t } from '../../../i18n'
import { PocketLine } from '../../../mexerica/pocket/PocketLine'
import { keyService } from '../../../mexerica/pocket/secretTitle'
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
  const service = keyService(name)

  return (
    <PocketLine
      end={saved ? 'done' : 'over'}
      data-tool-call-id={toolCallId}
      action={
        refused && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={refused.sending || state !== 'open'}
            onClick={refused.sendAgain}
          >
            {t('Try again')}
          </Button>
        )
      }
    >
      {service && <span className="me-1.5">{service}</span>}
      <span className="me-1.5 font-mono text-[12px]">{name}</span>
      {saved ?? t('This request is closed. Ask for the secret again in the chat.')}
      {refused && (
        <span role="alert" className="block text-status-danger">
          {t('Your message was not sent. Send it again.')}
        </span>
      )}
    </PocketLine>
  )
}
