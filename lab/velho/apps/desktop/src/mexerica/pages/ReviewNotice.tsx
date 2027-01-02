import { t } from '../../i18n'

import type { PublicationReview } from '../../../shared/mexerica/publication-review'

export function ReviewNotice({ review }: { review: PublicationReview | undefined }) {
  const label =
    review?.status === 'pending'
      ? t('In review')
      : review?.status === 'approved'
        ? t('Approved for publication')
        : review?.status === 'rejected'
          ? t('Rejected for publication')
          : null
  const reason =
    review?.status !== 'rejected'
      ? null
      : review.reason === 'unsafe_preview'
        ? t('Cannot preview safely.')
        : review.reason === 'offensive_content'
          ? t('Offensive content.')
          : review.reason === 'private_information'
            ? t('Exposes private information.')
            : null

  return label ? (
    <span role="status" className="block text-[12.5px] text-secondary">
      {[label, reason].filter(Boolean).join(' · ')}
    </span>
  ) : null
}
