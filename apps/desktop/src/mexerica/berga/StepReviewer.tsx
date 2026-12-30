import { t } from '../../i18n'

import type { BergaRequest } from './contract'

type Reviewer = NonNullable<BergaRequest['steps'][number]['reviewer']>

export function StepReviewer({ reviewer }: { reviewer: Reviewer }) {
  return (
    <div className="mt-1 break-words text-[12.5px] text-secondary">
      <p>
        {t('Requested reviewer')} <bdi>{reviewer.requestedModel}</bdi>
      </p>
      {reviewer.confirmedModel ? (
        <p>
          {t('Confirmed reviewer')} <bdi>{reviewer.confirmedModel}</bdi>
        </p>
      ) : (
        <p>{t('Reviewer not confirmed')}</p>
      )}
    </div>
  )
}
