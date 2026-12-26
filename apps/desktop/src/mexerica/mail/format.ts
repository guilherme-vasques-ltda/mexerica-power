// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How dates, folders and subjects read on the E-mail page.
import { locale, t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import type { FolderRole, MailFolder } from '../../../shared/mexerica/mail-contract'

/** The time for today, the day and month this year, the full date before that. */
export function shortDate(value: string, now = new Date()): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return ''
  if (date.toDateString() === now.toDateString()) return clockLabel(date)
  const sameYear = date.getFullYear() === now.getFullYear()

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

export function longDate(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return ''
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date)

  return `${day}, ${clockLabel(date)}`
}

const ROLE_NAMES: Record<Exclude<FolderRole, 'other'>, () => string> = {
  inbox: () => t('Received|mail'),
  sent: () => t('Sent|mail'),
  drafts: () => t('Provider drafts'),
  archive: () => t('Archive|mail folder'),
  junk: () => t('Spam'),
  trash: () => t('Trash|mail'),
}

export const folderLabel = (folder: Pick<MailFolder, 'name' | 'role'>) =>
  folder.role === 'other' ? folder.name : ROLE_NAMES[folder.role]()

export const subjectText = (subject: string) => subject || t('(no subject)')
