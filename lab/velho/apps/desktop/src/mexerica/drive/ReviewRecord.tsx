import { locale, t } from '../../i18n'

import type { ReviewRecord as RecordInfo } from './contract'

export function ReviewRecord({ record: { source, invitedAt, openedAt } }: { record: RecordInfo }) {
  return (
    <div className="space-y-1 text-xs text-secondary">
      {source && (
        <p className="wrap-anywhere font-medium text-main">
          {t('Source')} · {t('Project')} v{source.revision} · {source.title} ·{' '}
          {source.edited && `${t('Edited')} · `}
          {source.approved ? t('Approved version') : t('Not approved')}
        </p>
      )}
      {invitedAt && (
        <p>
          {t('Invitation created')} · {new Date(invitedAt).toLocaleString(locale)}
        </p>
      )}
      {openedAt && (
        <p>
          {t('Link accessed')} · {new Date(openedAt).toLocaleString(locale)} ·{' '}
          {t('An access does not prove who read the document.')}
        </p>
      )}
    </div>
  )
}
