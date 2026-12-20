import { metaPdfLimits } from '../../../shared/mexerica/meta-pdf'
import { locale, t } from '../../i18n'

import type { MetaPdfCoverage, MetaPdfIssue } from '../../../shared/mexerica/meta-pdf'

/** The most a reading may cost, rounded up to the cent so it never shows less. */
export const ceilingText = (micros: number, language: string = locale) =>
  new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(
    Math.ceil(micros / 10_000) / 100,
  )

export const dayText = (time: number, language: string = locale) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(time)

export function sizeText(bytes: number, language: string = locale) {
  const mega = bytes >= 1_000_000
  const unit = mega ? 'megabyte' : 'kilobyte'

  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    maximumFractionDigits: 1,
  }).format(Math.max(bytes / (mega ? 1_000_000 : 1_000), 0.1))
}

export const limitsText = () =>
  t(
    'PDFs with text up to {pages} pages. Images and figures are read only on the first {visual} pages. A protected PDF or one over {pages} pages is refused.',
    { pages: metaPdfLimits.pages, visual: metaPdfLimits.visualPages },
  )

export function coverageText({ pages, visualThrough }: MetaPdfCoverage) {
  return pages > visualThrough
    ? t('{pages} pages: text on all of them, images only on pages 1 to {visual}.', {
        pages,
        visual: visualThrough,
      })
    : t('{pages} pages: text and images.', { pages })
}

/** After Send: the request may already have left, so it never says nothing was sent. */
export function metaPdfRunIssueText(issue: MetaPdfIssue): string {
  if (issue === 'failed' || issue === 'cancelled')
    return t(
      'The reading did not finish. The PDF may already have reached Meta. It was not sent again.',
    )

  return metaPdfIssueText(issue)
}

export function metaPdfIssueText(issue: MetaPdfIssue): string {
  switch (issue) {
    case 'unavailable':
      return t('Reading PDFs with Meta is not available right now. Nothing was sent.')
    case 'invalid_media':
      return t('This file could not be read as a PDF, or it changed. Nothing was sent.')
    case 'protected_pdf':
      return t('This PDF is protected by a password. Nothing was sent.')
    case 'page_limit':
      return t('This PDF has more than {pages} pages. Nothing was sent.', {
        pages: metaPdfLimits.pages,
      })
    case 'cost_unverified':
      return t('The cost of this reading could not be proven, so nothing was sent.')
    case 'consent_required':
      return t('The review expired or was not approved, so nothing was sent. Review it again.')
    case 'cancelled':
      return t('Cancelled. Nothing more was sent.')
    case 'failed':
      return t('Could not finish this. Try again.')
  }
}
