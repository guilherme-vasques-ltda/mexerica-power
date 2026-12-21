import { metaPdfLimits } from '../../../shared/mexerica/meta-pdf'
import { locale, t } from '../../i18n'

import type { MetaPdfCoverage } from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfShownIssue } from './api'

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

/** What may be read, never a claim that it was read. */
export const coverageText = ({ textThrough, visualThrough }: MetaPdfCoverage) =>
  t('Up to {text} pages of text and {visual} of images.', {
    text: textThrough,
    visual: visualThrough,
  })

/** After Send only a refused review is known to stop before the PDF leaves; anything else may have reached Meta. */
export function metaPdfRunIssueText(issue: MetaPdfShownIssue): string {
  if (issue === 'consent_required') return metaPdfIssueText(issue)

  return t('The PDF may already have reached Meta. It was not sent again.')
}

/** Outside a run, a delivery that may have happened is the voluntary test. */
export function metaPdfIssueText(issue: MetaPdfShownIssue): string {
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
    case 'delivery_unknown':
      return t('The test may have reached Meta and made a charge. It was not sent again.')
  }
}
