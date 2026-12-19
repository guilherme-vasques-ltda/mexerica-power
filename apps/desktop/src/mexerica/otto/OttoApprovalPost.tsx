// The post a person approves on the card, as it will go out: network, account, time and every word.
import { t, locale } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'
import { dayFormat } from '../calendar/calendarData'

import { networkName } from './copy'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

type Proposal = {
  account?: unknown
  network?: unknown
  items?: unknown
  linkedinPage?: unknown
  at?: unknown
}

function when(at: string): string {
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/u.test(at)
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return at
  const text = `${dayFormat.format(date)} · ${timeFormat.format(date)}`
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return zoned
    ? `${text} · ${zoneLabel(zone, date)}`
    : `${text} · ${t('Time in your Otto account')}`
}

export function OttoApprovalPost({ input }: { input: unknown }) {
  const post = (input && typeof input === 'object' ? input : {}) as Proposal
  const network =
    post.network === 'x' || post.network === 'linkedin' || post.network === 'threads'
      ? networkName(post.network)
      : null
  const account = typeof post.account === 'string' ? post.account : null
  const items = Array.isArray(post.items)
    ? post.items.filter((item): item is string => typeof item === 'string')
    : []
  const page = typeof post.linkedinPage === 'string' && post.linkedinPage ? post.linkedinPage : null

  return (
    <div className="space-y-2 rounded-md border border-line-control/70 bg-surface-muted px-3 py-2.5 text-sm text-secondary">
      <p>{[network, account].filter(Boolean).join(' · ')}</p>
      <p>{typeof post.at === 'string' ? when(post.at) : t('Publish now')}</p>
      {page && <p>{`${t('LinkedIn page')} · ${page}`}</p>}
      {items.map((text, index) => (
        <p
          key={index}
          className="whitespace-pre-wrap break-words border-t border-line-control/60 pt-2 text-main"
        >
          {text}
        </p>
      ))}
    </div>
  )
}
