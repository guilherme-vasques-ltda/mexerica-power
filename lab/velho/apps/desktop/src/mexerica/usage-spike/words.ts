import { locale, t } from '../../i18n'
import { formatTokens, formatUsd } from '../../views/settings/tokenUsagePresentation'

import type { UsageSpikeNotice } from '../../../shared/mexerica/usage-spike'

/** Always "use", never "spent": most people do not pay by use. */
export const spikeTitle = (notice: UsageSpikeNotice): string =>
  t('Today you have already used {multiple} times your normal', {
    multiple: notice.multiple.toLocaleString(locale, { maximumFractionDigits: 1 }),
  })

export const spikeConversation = (notice: UsageSpikeNotice): string | null =>
  notice.conversation && t('What weighed most: “{title}”.', { title: notice.conversation.title })

/** Where the comparison comes from, so an estimate is never read as a bill. */
export const spikeBasis = (notice: UsageSpikeNotice): string =>
  notice.unit === 'cost'
    ? t('This is an estimate, not a charge. If you use a subscription, you don’t pay this amount.')
    : t('Compared by the amount of text the AI read and wrote, not by money.')

export const spikeAmounts = (notice: UsageSpikeNotice): string =>
  notice.unit === 'cost'
    ? t('Estimate at list prices: about {today} today, against {average} on a normal day.', {
        today: formatUsd(notice.today),
        average: formatUsd(notice.average),
      })
    : t('{today} tokens today, against {average} on a normal day.', {
        today: formatTokens(notice.today),
        average: formatTokens(notice.average),
      })
