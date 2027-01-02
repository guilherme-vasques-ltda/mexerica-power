import { ConfirmDialog } from '../../components/ConfirmDialog'
import { t } from '../../i18n'

import { useRenewalQuestion } from './renewal'

/** Closing it is a no. */
export function RenewalQuestion({ sessionId }: { sessionId?: string }) {
  const question = useRenewalQuestion(sessionId)

  return (
    <ConfirmDialog
      open={question !== undefined}
      title={t('Start a new AI session?')}
      description={
        <div className="space-y-2">
          {question && question.names.length > 0 && (
            <p className="font-medium text-main">{question.names.join(', ')}</p>
          )}
          <p>
            {t(
              'Mexerica found no way to compact this AI. A new session restarts its context with only the recent messages. Your messages stay in the chat, but the AI loses the older details, and this cannot be undone.',
            )}
          </p>
        </div>
      }
      confirmLabel={t('Start new session')}
      destructive
      onConfirm={() => question?.answer(true)}
      onClose={() => question?.answer(false)}
    />
  )
}
