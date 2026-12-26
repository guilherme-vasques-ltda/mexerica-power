import { SOURCE_KEYS, SOURCE_PREVIEW } from './sources/types.ts'

import type { SourceGroup, SourceKey, SourceSearch } from './sources/types.ts'

/** What the unified search lists: everything it finds, or one kind of it. */
export type SearchFilter = 'all' | 'bots' | 'tasks' | 'messages' | 'inbox' | SourceKey

export const SEARCH_FILTERS: readonly SearchFilter[] = ['all', 'bots', 'tasks', 'messages', 'inbox']

/** How many results of a kind the search found; with `more`, at least that many. */
export type Tally = { count: number; more: boolean }
export type Tallies = Partial<Record<SearchFilter, Tally>>

export const isSource = (filter: SearchFilter): filter is SourceKey =>
  (SOURCE_KEYS as readonly string[]).includes(filter)

/** The chips on screen: the fixed ones, then each source that found something or is chosen. */
export const shownFilters = (filter: SearchFilter, tallies: Tallies): SearchFilter[] => [
  ...SEARCH_FILTERS,
  ...SOURCE_KEYS.filter((key) => key === filter || (tallies[key]?.count ?? 0) > 0),
]

/** Where Tab goes with something typed: along the chips, then People, and around again. */
export function nextStop(
  filters: readonly SearchFilter[],
  current: SearchFilter | 'people',
  back: boolean,
): SearchFilter | 'people' {
  const stops = [...filters, 'people' as const]
  const at = stops.indexOf(current) + (back ? -1 : 1)

  return stops[(at + stops.length) % stops.length]
}

/** Whether a kind of result shows under the filter chosen. */
export const filterShows = (filter: SearchFilter, kind: Exclude<SearchFilter, 'all'>) =>
  filter === 'all' || filter === kind

/** The sources to list: a few rows of each together, or all the rows of the one chosen. */
export const listedSources = (groups: SourceGroup[], filter: SearchFilter): SourceGroup[] =>
  groups
    .filter(({ key }) => filterShows(filter, key))
    .map(({ key, found }) => ({
      key,
      found: filter === 'all' ? { ...found, items: found.items.slice(0, SOURCE_PREVIEW) } : found,
    }))

/** What is still to say about the sources under the filter chosen. */
export const noticedSources = (sources: SourceSearch, filter: SearchFilter): SourceSearch => ({
  ...sources,
  groups: sources.groups.filter(({ key }) => filterShows(filter, key)),
  pending: sources.pending.filter((key) => filterShows(filter, key)),
  failed: sources.failed.filter((key) => filterShows(filter, key)),
})

/** The conversations a search found as the sidebar lists them: Bots and chats, then Tasks. */
export function splitSessions<T>(
  sessions: readonly T[],
  filter: SearchFilter,
  onBots: (session: T) => boolean,
) {
  const chats = filterShows(filter, 'bots') ? sessions.filter((session) => onBots(session)) : []
  const tasks = filterShows(filter, 'tasks') ? sessions.filter((session) => !onBots(session)) : []

  return { chats, tasks, ordered: [...chats, ...tasks] }
}

/** Add the retry action to the dialog's Tab cycle while message search is down. */
export function focusMessageRetry(dialog: HTMLElement, input: HTMLElement | null, back: boolean) {
  const retry = dialog.querySelector<HTMLButtonElement>('[data-message-retry]')

  if (!retry) return false
  if (document.activeElement === retry) {
    input?.focus()

    return back
  }
  if (back || document.activeElement !== input) return false
  retry.focus()

  return true
}
