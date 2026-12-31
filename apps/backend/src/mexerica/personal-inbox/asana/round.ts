// One read of an account: every workspace's open tasks, then the stories of the ones that changed
// since the last read, up to a ceiling per round.
import { InboxError } from '../types'

import { listStories, listTasks, listWorkspaces } from './api'

import type { InboxAccess, InboxDeps, InboxListing, InboxReason, InboxSourceItem } from '../types'
import type { AsanaStory, AsanaTask, AsanaWorkspace } from './api'

export const MAX_STORY_READS = 40
const AT_ONCE = 5
/** Past this into the round no more stories are asked: the server stops waiting at 20 seconds. */
const ROUND_MS = 9_000

/** What is known of each task, to ask its stories again only when it changes. */
export type Known = Map<string, { modifiedAt: string; item: InboxSourceItem }>

type Found = { workspace: AsanaWorkspace; task: AsanaTask; ref: string }

type Gaps = { reason?: InboxReason; retryAt?: number }

/** Only being assigned and other people's comments are activity; nothing else moves a task. */
function activity(task: AsanaTask, stories: AsanaStory[], me: string) {
  const newest = (rows: AsanaStory[]) =>
    rows.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const assigned = newest(stories.filter((s) => s.kind === 'assigned' && s.assignee === me))
  const comment = newest(
    stories.filter((s) => s.kind === 'comment_added' && s.by && s.by.gid !== me),
  )
  const since = assigned?.at ?? task.createdAt
  const commented = comment && Date.parse(comment.at) > Date.parse(since) ? comment : undefined

  return { at: commented?.at ?? since, commented }
}

function itemOf({ workspace, task, ref }: Found, stories: AsanaStory[], me: string) {
  const { at, commented } = activity(task, stories, me)

  return {
    ref,
    reasons: commented ? ['assigned', 'comment'] : ['assigned'],
    title: task.name,
    place: task.projects.join(', ') || workspace.name,
    ...(commented?.by?.name && { person: commented.by.name }),
    at: new Date(at).toISOString(),
    version: Date.parse(at),
    url: task.url,
  }
}

const dueOf = ({ dueAt, dueOn }: AsanaTask) => {
  if (dueAt) return { due: { at: dueAt } }

  return dueOn ? { due: { date: dueOn } } : {}
}

/** Notes why the answer is not whole. A refused token and a request to wait are not gaps. */
function gap(gaps: Gaps, error: unknown) {
  if (!(error instanceof InboxError) || error.kind === 'auth') throw error
  if (error.kind === 'rate_limited') {
    gaps.reason = 'rate_limited'
    gaps.retryAt = error.retryAt
  } else gaps.reason ??= error.kind === 'access' ? 'access' : 'unreachable'
}

async function openTasks(access: InboxAccess, deps: InboxDeps, gaps: Gaps) {
  const workspaces = await listWorkspaces(access.accessToken, deps)
  const found: Found[] = []
  // Workspaces whose open tasks are now known: those that answered and those that refused.
  const seen = new Set<string>()
  let answered = 0

  if (!workspaces.whole) gaps.reason = 'limit'
  for (const workspace of workspaces.rows) {
    try {
      const tasks = await listTasks(workspace.gid, access.accessToken, deps)

      answered++
      seen.add(workspace.gid)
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

/** Reads the stories of `stale`, newest change first, keeping each result in `known`. */
async function refresh(
  stale: Found[],
  access: InboxAccess,
  known: Known,
  deps: InboxDeps,
  gaps: Gaps,
  deadline: number,
) {
  const queue = stale.toSorted(
    (a, b) => Date.parse(b.task.modifiedAt) - Date.parse(a.task.modifiedAt),
  )
  let asked = 0
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (gaps.retryAt) return
      if (asked >= MAX_STORY_READS || Date.now() > deadline) {
        gaps.reason ??= 'limit'

        return
      }
      asked++
      try {
        const stories = await listStories(next.task.gid, access.accessToken, deps)
        const item = { ...itemOf(next, stories.rows, access.externalUserId), ...dueOf(next.task) }

        known.set(next.ref, { modifiedAt: next.task.modifiedAt, item })
      } catch (error) {
        // A task the person can no longer see leaves on its own; the list is still whole.
        // Any other failure keeps what was known of it until it can be read again.
        if (error instanceof InboxError && error.kind === 'access') known.delete(next.ref)
        else gap(gaps, error)
      }
    }
  }

  await Promise.all(Array.from({ length: AT_ONCE }, worker))
}

export async function readRound(
  access: InboxAccess,
  known: Known,
  deps: InboxDeps,
): Promise<{ listing: InboxListing; retryAt?: number }> {
  const gaps: Gaps = {}
  const deadline = Date.now() + ROUND_MS
  const { found, settled, none } = await openTasks(access, deps, gaps)
  const open = new Set(found.map(({ ref }) => ref))

  for (const ref of known.keys()) {
    if (!open.has(ref) && settled(ref.split(':')[0] ?? '')) known.delete(ref)
  }
  const stale = found.filter(({ ref, task }) => known.get(ref)?.modifiedAt !== task.modifiedAt)

  await refresh(stale, access, known, deps, gaps, deadline)
  const items = [...known.values()].map(({ item }) => item)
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
