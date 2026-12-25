// The page's search in the words Outlook understands.
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { searchOf } from './message-view'

import type { OutlookMessage } from './outlook-message'

export type OutlookSearch = {
  query: Record<string, string>
  /** What Outlook cannot look for together with words, checked on what it found. */
  keep?: (message: OutlookMessage) => boolean
}

const NEWEST = 'receivedDateTime desc'
const FILES = /(?:^|\s)has:attachment(?=\s|$)/giu
const isoDay = (date: Date) => date.toISOString().slice(0, 10)
const usDay = (date: Date) => isoDay(date).replace(/^(\d+)-(\d+)-(\d+)$/u, '$2/$3/$1')

/** Plain words only: nothing the person types can become an operator of Outlook's own language. */
function words(value: unknown, property = ''): string[] {
  return String(value)
    .split(/[\s"'()\\:<>=*,;]+/u)
    .map((word) => word.replace(/^[-+]+/u, ''))
    .filter(Boolean)
    .map(
      (word) =>
        property + (/^(?:and|or|not|near|onear|words)$/iu.test(word) ? word.toLowerCase() : word),
    )
}

export function outlookSearch(q: string | undefined): OutlookSearch {
  const typed = q ?? ''
  const files = typed.replace(FILES, ' ') !== typed
  const { from, to, cc, subject, text, since, before, seen, flagged } = searchOf(
    typed.replace(FILES, ' '),
  )
  const asked = Object.entries({ from, to, cc, subject }).filter(([, value]) => value !== undefined)
  const found = [
    ...asked.flatMap(([name, value]) => words(value, `${name}:`)),
    ...(text === undefined ? [] : words(text)),
  ]
  const [start, end] = [since, before].map((date) => (date ? new Date(date) : undefined))

  if ((asked.length || text !== undefined) && !found.length) throw mailErrors.searchUnsupported()
  if (!found.length)
    return {
      query: {
        $orderby: NEWEST,
        // Outlook sorts by a property only when the filter starts with it.
        ...(start || end || files || seen !== undefined || flagged
          ? {
              $filter: [
                `receivedDateTime ge ${isoDay(start ?? new Date(0))}T00:00:00Z`,
                ...(end ? [`receivedDateTime lt ${isoDay(end)}T00:00:00Z`] : []),
                ...(files ? ['hasAttachments eq true'] : []),
                ...(seen === undefined ? [] : [`isRead eq ${String(seen)}`]),
                ...(flagged ? [`flag/flagStatus eq 'flagged'`] : []),
              ].join(' and '),
            }
          : {}),
      },
    }
  const terms = [
    ...found,
    ...(start ? [`received>=${usDay(start)}`] : []),
    ...(end ? [`received<${usDay(end)}`] : []),
    ...(files ? ['hasAttachments:true'] : []),
  ]

  return {
    query: { $search: `"${terms.join(' AND ')}"` },
    ...(seen !== undefined || flagged
      ? {
          keep: (message) =>
            (seen === undefined || message.isRead === seen) &&
            (!flagged || message.flag?.flagStatus === 'flagged'),
        }
      : {}),
  }
}

/** Where the next page starts, as Microsoft wrote it. The rest of the address is made here again. */
export function cursorOf(next: unknown): string | null {
  if (typeof next !== 'string' || !URL.canParse(next)) return null
  const { searchParams } = new URL(next)
  const place = new URLSearchParams()

  for (const name of ['$skip', '$skiptoken']) {
    const value = searchParams.get(name)

    if (value) place.set(name, value)
  }
  const cursor = place.toString()

  if (cursor.length > LIMITS.cursorChars) throw mailErrors.outlookUnreachable()

  return cursor || null
}

export function placeAfter(cursor: string | undefined): Record<string, string> {
  const place = new URLSearchParams(cursor)

  return Object.fromEntries(
    ['$skip', '$skiptoken'].flatMap((name) => {
      const value = place.get(name)

      return value ? [[name, value]] : []
    }),
  )
}
