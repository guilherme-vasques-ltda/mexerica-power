import { t } from '../../../i18n'
import { formatTime } from './fields'

import type { Choice } from '../../../../shared/mexerica/council-decision'

export function ChoiceView({ choice }: { choice: Choice }) {
  return (
    <>
      <p>
        {t('Decision')} · {choice.decision}
      </p>
      {choice.reason && (
        <p>
          {t('Reason')} · {choice.reason}
        </p>
      )}
      {choice.responsible && (
        <p>
          {t('Assignee')} · {choice.responsible}
        </p>
      )}
      {choice.due && (
        <p>
          {t('Deadline')} · {formatTime(choice.due)}
        </p>
      )}
      {choice.reconsider && (
        <p>
          {t('What would change the choice?')} · {choice.reconsider}
        </p>
      )}
      {choice.expected && (
        <p>
          {t('Expected result')} · {choice.expected}
        </p>
      )}
      <p>
        {t('What was done')} · {choice.execution || '—'}
      </p>
    </>
  )
}
