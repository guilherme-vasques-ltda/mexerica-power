// When a page was written or updated, in words the reader recognizes.
import { locale, t } from '../../../i18n'

import type {
  WikiAnswer,
  WikiPage,
  WikiVersionSummary,
} from '../../../../shared/mexerica/project-wiki.ts'

const DAY = 86_400_000

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

function clockTime(date: Date) {
  const parts = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'

  if (locale === 'pt-BR' || locale === 'pt-PT') return `${hour}h${minute}`

  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
}

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase(locale) + text.slice(1)

export function formatMoment(at: string, now = new Date()): string {
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return at
  const time = clockTime(date)
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY)

  if (days === 0) return lowerFirst(t('Today at {time}', { time }))
  if (days === 1) return lowerFirst(t('Yesterday at {time}', { time }))
  const day = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date)

  return t('{date} at {time}', { date: day, time })
}

export function formatDay(at: string): string {
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return at

  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(date)
}

export function formatShortDay(at: string): string {
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return at

  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date)
}

function latestFor(
  pageId: string,
  versions: readonly WikiVersionSummary[] | undefined,
): WikiVersionSummary | undefined {
  if (!versions) return undefined
  let latest: WikiVersionSummary | undefined

  for (const version of versions) {
    if (version.created) continue
    if (!version.changes.some((change) => change.page === pageId)) continue
    if (!latest || version.revision > latest.revision) latest = version
  }

  return latest
}

/** "Updated today at 15h20" when a version touched the page; "Written on 20 December" otherwise. */
export function whenOf(
  page: WikiPage,
  state: Pick<WikiAnswer, 'changes'>,
  versions?: readonly WikiVersionSummary[],
  now = new Date(),
): string {
  const version = latestFor(page.id, versions)

  if (version) return t('Updated {when}|wiki', { when: formatMoment(version.at, now) })
  if (!versions && state.changes.some((change) => change.page === page.id) && page.changedAt)
    return t('Updated {when}|wiki', { when: formatMoment(page.changedAt, now) })

  return t('Written on {date}', { date: formatDay(page.changedAt) })
}
