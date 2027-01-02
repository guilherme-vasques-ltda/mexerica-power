// What the server asks the person to look at in the date a card would set (MEP-461). Codes only;
// an older server sends none.
import { t } from '../../i18n/index.ts'

const DATE_WARNINGS = [
  'in_past',
  'end_before_start',
  'outside_requested_window',
  'far_future',
] as const

type DateWarning = (typeof DATE_WARNINGS)[number]

/** A code this app does not know is left out rather than shown raw. */
export function cardDateWarnings(input: unknown): DateWarning[] {
  const body = (input as { mexericaDeviceApp?: { dateWarnings?: unknown } } | null)
    ?.mexericaDeviceApp
  const sent: unknown[] = Array.isArray(body?.dateWarnings) ? body.dateWarnings : []

  return DATE_WARNINGS.filter((warning) => sent.includes(warning))
}

export function dateWarningText(warning: DateWarning): string {
  switch (warning) {
    case 'in_past':
      return t('The new time has already passed.')
    case 'end_before_start':
      return t('The end is not after the start.')
    case 'outside_requested_window':
      return t('The new date is outside the period you asked for.')
    case 'far_future':
      return t('The new date is more than a year away.')
  }
}
