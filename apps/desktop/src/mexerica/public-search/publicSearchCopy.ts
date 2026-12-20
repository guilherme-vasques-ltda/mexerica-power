import {
  microsExact,
  microsUpToCent,
  PUBLIC_SEARCH_MAX_COST_MICROS,
  PUBLIC_SEARCH_MIN_COST_MICROS,
} from '../../../shared/mexerica/public-search'
import { locale, t } from '../../i18n'

import type { PublicSearchFailure } from '../../../shared/mexerica/public-search'

const usd = (amount: number, language: string, digits: number) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(amount)

/** A ceiling as it is, down to the micro-dollar when it is not whole cents. */
export const ceilingText = (micros: number, language: string = locale) =>
  usd(microsExact(micros), language, 6)

/** "0.50" written the way the person's language writes it; the field takes a dot or a comma. */
export const costPlaceholder = (language: string = locale) =>
  new Intl.NumberFormat(language, { minimumFractionDigits: 2, useGrouping: false }).format(0.5)

/** A reserve rounded up to the cent. */
export const reserveText = (micros: number, language: string = locale) =>
  usd(microsUpToCent(micros), language, 2)

export const costRangeText = () =>
  t('Enter an amount between {min} and {max}.', {
    min: ceilingText(PUBLIC_SEARCH_MIN_COST_MICROS),
    max: ceilingText(PUBLIC_SEARCH_MAX_COST_MICROS),
  })

export function publicSearchFailureText(reason: PublicSearchFailure['reason']): string {
  switch (reason) {
    case 'unavailable':
      return t('Web search is not available in this chat.')
    case 'invalid':
      return t('Check the search text and the cost limit.')
    case 'unproven':
      return t('The server did not prove the cost limit, so nothing was sent.')
    case 'changed':
      return t('Something changed after the review, so nothing was sent. Review the cost again.')
    case 'expired':
      return t('This offer expired, so nothing was sent. Review the cost again.')
    case 'refused':
      return t('The server refused this search. Nothing was sent.')
    case 'unknown':
      return t('It was not sent again. Check this chat before you try again.')
    case 'failed':
      return t('Could not prepare the search. Try again.')
  }
}
