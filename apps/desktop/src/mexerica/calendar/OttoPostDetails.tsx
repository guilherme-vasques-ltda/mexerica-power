// The detail of a post scheduled in Otto: when, where and the text. Read only here.
import { ExternalLink } from 'lucide-react'

import { t, locale } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'
import { networkName } from '../otto/copy'

import { dayFormat } from './calendarData'

import type { OttoOccurrence } from './calendarOtto'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

export function OttoPostDetails({ row, timeZone }: { row: OttoOccurrence; timeZone: string }) {
  const { otto } = row
  const network =
    otto.network === 'x' || otto.network === 'linkedin' || otto.network === 'threads'
      ? networkName(otto.network)
      : null

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)} · {timeFormat.format(row.start)}
        </time>{' '}
        · {zoneLabel(timeZone, row.start)}
      </p>
      <p>{[t('Scheduled post'), network, otto.accountName].filter(Boolean).join(' · ')}</p>
      <p className="whitespace-pre-wrap break-words text-main">{otto.text}</p>
      {otto.ottoUrl && (
        <a
          href={otto.ottoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-fit items-center gap-1.5 text-primary underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {t('Open in Otto')}
        </a>
      )}
    </div>
  )
}
