// One read of an account: every workspace's open tasks, then the stories of the ones that changed
// since the last read, up to a ceiling per round. What is left of the ceiling reads again the ones
// read longest ago, because a new comment may not show as a change in the task.
import { InboxError } from '../types'

import { listStories, listTasks, listWorkspaces } from './api'

import type { InboxAccess, InboxDeps, InboxListing, InboxReason, InboxSourceItem } from '../types'
import type { AsanaStory, AsanaTask, AsanaWorkspace } from './api'

export const MAX_STORY_READS = 40
export const MAX_REREADS = 10
const STORY_PAGES = 3
const AT_ONCE = 5
/** Past this into the round no new request begins: the server stops waiting at 20 seconds. */
const ROUND_MS = 9_000

type Activity = { reasons: string[]; person?: string; at: string }

/** What is known of each task; `gap` says why its stories were not read whole. */
type Entry = {
  found: Found
  activity: Activity
  modifiedAt: string
  gap?: 'access' | 'limit'
  checkedAt: number
}

export type Known = Map<string, Entry>

type Found = { workspace: AsanaWorkspace; task: AsanaTask; ref: string }

type Gaps = { reason?: InboxReason; retryAt?: number }

/** Only being assigned and other people's comments are activity; nothing else moves a task. */
function activityOf(task: AsanaTask, stories: AsanaStory[], me: string): Activity {
  const newest = (rows: AsanaStory[]) =>
    rows.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const assigned = newest(stories.filter((s) => s.kind === 'assigned' && s.assignee === me))
  const comment = newest(
    stories.filter((s) => s.kind === 'comment_added' && s.by && s.by.gid !== me),
  )
  const since = assigned?.at ?? task.createdAt
  const commented = comment && Date.parse(comment.at) > Date.parse(since) ? comment : undefined

  return {
    reasons: commented ? ['assigned', 'comment'] : ['assigned'],
    ...(commented?.by?.name && { person: commented.by.name }),
    at: new Date(commented?.at ?? since).toISOString(),
  }
}

const dueOf = ({ dueAt, dueOn }: AsanaTask) => {
  if (dueAt) return { due: { at: dueAt } }

  return dueOn ? { due: { date: dueOn } } : {}
}

/** The rows: the activity last read, on the task as it was last listed. */
export const itemsOf = (known: Known): InboxSourceItem[] =>
  [...known.values()].map(({ found: { workspace, task, ref }, activity }) => ({
    ref,
    ...activity,
    title: task.name,
    place: task.projects.join(', ') || workspace.name,
    version: Date.parse(activity.at),
    url: task.url,
    ...dueOf(task),
  }))

/** Notes why the answer is not whole. A refused token and a request to wait are not gaps. */
function gap(gaps: Gaps, error: unknown) {
  if (!(error instanceof InboxError) || error.kind === 'auth') throw error
  if (error.kind === 'rate_limited') {
    gaps.reason = 'rate_limited'
    gaps.retryAt = error.retryAt
  } else gaps.reason ??= error.kind === 'access' ? 'access' : 'unreachable'
}

async function openTasks(access: InboxAccess, deps: InboxDeps, gaps: Gaps, deadline: number) {
  const workspaces = await listWorkspaces(access.accessToken, deps, deadline)
  const found: Found[] = []
  // Workspaces whose open tasks are now known: those that answered in full and those that refused.
  const seen = new Set<string>()
  let answered = 0

  if (!workspaces.whole) gaps.reason = 'limit'
  for (const [at, workspace] of workspaces.rows.entries()) {
    if (at && Date.now() > deadline) {
      gaps.reason ??= 'limit'
      break
    }
    try {
      const tasks = await listTasks(workspace.gid, access.accessToken, deps, deadline)

      answered++
      if (!tasks.late) seen.add(workspace.gid)
      if (!tasks.whole) gaps.reason ??= 'limit'
      for (const task of tasks.rows) {
        found.push({ workspace, task, ref: `${workspace.gid}:${task.gid}` })
      }
    } catch (error) {
      if (error instanceof InboxError && error.kind === 'access') seen.add(workspace.gid)
      gap(gaps, error)
      if (gaps.retryAt) break
    }
  }

  const listed = new Set(workspaces.rows.map(({ gid }) => gid))
  /** Whether what is known of a task in this workspace may be dropped when it is not listed. */
  const settled = (gid: string) => seen.has(gid) || (workspaces.whole && !listed.has(gid))

  return { found, settled, none: answered === 0 && workspaces.rows.length > 0 }
}

type Round = { access: InboxAccess; known: Known; deps: InboxDeps; gaps: Gaps; deadline: number }

async function readTask(found: Found, { access, known, deps, gaps, deadline }: Round) {
  const { task, ref } = found
  const before = known.get(ref)
  const checkedAt = deps.now?.() ?? Date.now()
  const keep = (activity: Activity, missing?: Entry['gap']) => {
    known.set(ref, { found, activity, modifiedAt: task.modifiedAt, gap: missing, checkedAt })
  }

  try {
    const options = { pages: STORY_PAGES, deadline }
    const stories = await listStories(task.gid, access.accessToken, deps, options)
    const activity = activityOf(task, stories.rows, access.externalUserId)

    if (stories.whole) keep(activity)
    // Part of the stories does not take back newer activity that an earlier read found.
    else keep(before && before.activity.at > activity.at ? before.activity : activity, 'limit')
  } catch (error) {
    // The task is still listed as the person's: it stays, with nothing its stories would tell.
    // Any other failure keeps what was known of it, and it waits its turn again.
    if (error instanceof InboxError && error.kind === 'access') {
      keep(activityOf(task, [], access.externalUserId), 'access')
    } else if (before) before.checkedAt = checkedAt
    gap(gaps, error)
  }
}

/**
 * The tasks to read now. Those never read go first, then those that changed, then those not read
 * whole together with the ones read longest ago. Known tasks take turns by when they were read.
 */
function queueOf(found: Found[], known: Known) {
  const byCheck = (rows: Found[]) =>
    rows.toSorted((a, b) => (known.get(a.ref)?.checkedAt ?? 0) - (known.get(b.ref)?.checkedAt ?? 0))
  const fresh = found
    .filter(({ ref }) => !known.has(ref))
    .toSorted((a, b) => Date.parse(b.task.modifiedAt) - Date.parse(a.task.modifiedAt))
  const seen = found.filter(({ ref }) => known.has(ref))
  const changed = seen.filter(({ ref, task }) => known.get(ref)?.modifiedAt !== task.modifiedAt)
  const rest = seen.filter((each) => !changed.includes(each))
  const half = rest.filter(({ ref }) => known.get(ref)?.gap)
  const oldest = byCheck(rest.filter((each) => !half.includes(each))).slice(0, MAX_REREADS)

  return {
    queue: [...fresh, ...byCheck(changed), ...byCheck([...half, ...oldest])],
    urgent: fresh.length + changed.length,
  }
}

/** Reads stories up to the ceiling; a new or changed task left out makes the answer not whole. */
async function refresh(found: Found[], round: Round) {
  const { queue, urgent } = queueOf(found, round.known)
  let asked = 0
  const worker = async () => {
    while (asked < queue.length && !round.gaps.retryAt) {
      if (asked >= MAX_STORY_READS || Date.now() > round.deadline) {
        if (asked < urgent) round.gaps.reason ??= 'limit'

        return
      }
      await readTask(queue[asked++]!, round)
    }
  }

  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  // A task still not read whole keeps the answer partial, whether or not its turn came.
  for (const { gap: missing } of round.known.values()) {
    if (missing) round.gaps.reason ??= missing
  }
}

export async function readRound(
  access: InboxAccess,
  known: Known,
  deps: InboxDeps,
): Promise<{ listing: InboxListing; retryAt?: number }> {
  const gaps: Gaps = {}
  const deadline = Date.now() + ROUND_MS
  const { found, settled, none } = await openTasks(access, deps, gaps, deadline)
  const open = new Set(found.map(({ ref }) => ref))

  for (const ref of known.keys()) {
    if (!open.has(ref) && settled(ref.split(':')[0] ?? '')) known.delete(ref)
  }
  for (const each of found) {
    const entry = known.get(each.ref)

    if (entry) entry.found = each
  }
  await refresh(found, { access, known, deps, gaps, deadline })
  const items = itemsOf(known)
  const coverage = !gaps.reason ? 'complete' : none && !items.length ? 'unavailable' : 'partial'

  return {
    retryAt: gaps.retryAt,
    listing: {
      items,
      coverage,
      ...(gaps.reason && { reason: gaps.reason }),
      ...(gaps.retryAt && { retryAt: new Date(gaps.retryAt).toISOString() }),
    },
  }
}
