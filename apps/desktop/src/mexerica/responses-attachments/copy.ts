import { t } from '../../i18n'

import type { InspectIssue, PrepareIssue } from './contract.ts'
import type { RangeIssue, TotalIssue } from './selection.ts'

/** Every text of the attachment confirmation, read in the app language at call time. */
export const consentCopy = () => ({
  title: (provider: string) => t('Send attachments to {provider}?', { provider }),
  description: (provider: string, model: string) =>
    t(
      'They go only with this reply, through your {provider} connection ({model}). {provider} may charge your account for this use.',
      { provider, model },
    ),
  coverage: t(
    'The AI receives the whole PDF and only the clips you choose, and may not read all of it. The reply says which parts it used.',
  ),
  checking: t('Checking attachments…'),
  wholePdf: (count: number) => t('The whole file goes. Pages: {count}.', { count }),
  start: t('Start|clip'),
  end: t('End|clip'),
  length: (length: string) => t('Recording length: {length}', { length }),
  clipHint: (minutes: number) => t('Up to {minutes} minutes per clip.', { minutes }),
  used: (used: string, limit: string) => t('{used} of {limit}', { used, limit }),
  cancel: t('Cancel'),
  withoutReading: t('Send without reading'),
  unreadable: t('Remove the files that cannot be read, or send everything without reading.'),
  send: t('Send attachments'),
  preparing: t('Preparing…'),
  failed: t('Could not prepare the attachments'),
})

export function rangeIssueText(
  issue: RangeIssue,
  detail: { pages?: number; length?: string; minutes?: number },
) {
  if (issue === 'pages') return consentCopy().wholePdf(detail.pages ?? 1)
  if (issue === 'clip')
    return t('Choose up to {minutes} minutes of this recording.', { minutes: detail.minutes ?? 20 })

  return t('Choose a start before the end, within {length}.', { length: detail.length ?? '' })
}

export function totalIssueText(issue: TotalIssue, detail: { count: number; size: string }) {
  return issue === 'count'
    ? t('Choose up to {count} attachments.', { count: detail.count })
    : t('The attachments add up to more than {size}. Remove one or choose a shorter clip.', {
        size: detail.size,
      })
}

export function inspectIssueText(issue: InspectIssue) {
  if (issue === 'limit') return t('This file is too large to read.')
  if (issue === 'unavailable') return t('Could not open this file.')

  return t('Only PDF and mono 16-bit WAV files can be read.')
}

export function prepareIssueText(issue: PrepareIssue) {
  if (issue === 'consent_required') return t('The confirmation expired. Send again to confirm.')
  if (issue === 'limit')
    return t('The attachments are over the limit. Choose fewer or shorter parts.')
  if (issue === 'unavailable')
    return t('An attachment changed or is no longer available. Attach it again.')

  return t('An attachment cannot be read. Remove it and try again.')
}

export const coverageCopy = () => ({
  heading: t('What the AI received'),
  pdfRange: (first: number, last: number, count: number) =>
    t('Pages {first}–{last} of {count}', { first, last, count }),
  audioRange: (start: string, end: string, length: string) =>
    t('From {start} to {end} of {length}', { start, end, length }),
  partial: t('Part of the file was not sent.'),
  unknown: t('There is no confirmation that the AI read all of it.'),
  cited: t('Parts the AI cited, not checked'),
  page: (page: number) => t('Page {page}', { page }),
  noEvidence: t('The AI did not cite any part of this file.'),
})
