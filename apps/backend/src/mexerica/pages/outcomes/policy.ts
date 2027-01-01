import type { PublishedPage } from '../gateway'

export const DAYS = [14, 28] as const
export type Day = (typeof DAYS)[number]
const DAY_SECONDS = 24 * 60 * 60

export type Snapshot = Pick<PublishedPage, 'id' | 'title' | 'version' | 'updated' | 'expiresAt'>
export type Counts = { before: number | null; after: number | null }
export type Entry = { id: string } & Counts
export type Result = {
  state: 'improved' | 'no_improvement' | 'insufficient' | 'page_changed'
  used: string[]
  excluded: string[]
  targetChange?: number
  controlChange?: number
}

export function windows(published: number, day: Day) {
  return { start: published - day * DAY_SECONDS, end: published + day * DAY_SECONDS }
}

export function available(page: PublishedPage | undefined, now: number): page is PublishedPage {
  return !!page && page.visibility === 'link' && (!page.expiresAt || page.expiresAt > now)
}

export function snapshot({ id, title, version, updated, expiresAt }: PublishedPage): Snapshot {
  return { id, title, version, updated, ...(expiresAt ? { expiresAt } : {}) }
}

export function unchanged(
  page: PublishedPage | undefined,
  old: Snapshot,
  end: number,
  now: number,
) {
  return (
    available(page, now) &&
    page.version === old.version &&
    page.updated === old.updated &&
    (!old.expiresAt || old.expiresAt >= end)
  )
}

export function comparable(page: PublishedPage, target: Snapshot, now: number) {
  return (
    page.id !== target.id &&
    available(page, now) &&
    page.updated <= windows(target.updated, 28).start
  )
}

const relative = ({ before, after }: Counts) =>
  before === null || before === 0 || after === null ? null : (after - before) / before

/** Compare the relative change with the average change among complete, unchanged controls. */
export function judge(
  target: Snapshot,
  controls: Snapshot[],
  pages: ReadonlyMap<string, PublishedPage>,
  day: Day,
  fullWindows: boolean,
  direction: 'higher' | 'lower',
  counts: Counts,
  entries: Entry[],
  now: number,
): Result {
  const { end } = windows(target.updated, day)
  const excluded: string[] = []
  const used: string[] = []
  const changes: number[] = []

  if (!unchanged(pages.get(target.id), target, end, now))
    return { state: 'page_changed', used, excluded }
  for (const control of controls) {
    if (!unchanged(pages.get(control.id), control, end, now)) {
      excluded.push(control.id)
      continue
    }
    const entry = entries.find(({ id }) => id === control.id)
    const change = entry && relative(entry)

    if (change === undefined || change === null) continue
    used.push(control.id)
    changes.push(change)
  }
  const targetChange = relative(counts)

  if (
    !fullWindows ||
    targetChange === null ||
    used.length < Math.max(2, Math.ceil(controls.length / 2))
  )
    return { state: 'insufficient', used, excluded }
  const controlChange = changes.reduce((sum, value) => sum + value, 0) / changes.length
  // Compare at the same precision as the displayed percentages.
  const shownTarget = Math.round(targetChange * 1000)
  const shownControl = Math.round(controlChange * 1000)
  const better =
    direction === 'higher'
      ? shownTarget > Math.max(0, shownControl)
      : shownTarget < Math.min(0, shownControl)

  return {
    state: better ? 'improved' : 'no_improvement',
    used,
    excluded,
    targetChange,
    controlChange,
  }
}
