// The person's sync between one Todoist project and one list of My tasks: an own choice, apart
// from the Bots, that starts only after they saw what would be copied. Pausing or turning it off
// never removes a task from either side.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { connected } from '../connections'
import { ready, todoistSyncs } from '../store'

import { hash } from './fields'
import { readTasks, tasksOn } from './local'
import { previewSync } from './preview'
import { runOne } from './round'

import type { SyncChoice } from './preview'
import type {
  EndedReason,
  SyncConflict,
  SyncField,
  SyncHeld,
  SyncLink,
  SyncProblem,
  SyncSide,
} from './types'
import type { Owner } from '../connections'
import type { TodoistDeps } from '../tokens'

export type SyncView = {
  project: { id: string; name: string }
  listId: string
  state: SyncLink['state']
  problem: SyncProblem | null
  running: boolean
  linked: number
  held: SyncHeld[]
  ended: Partial<Record<EndedReason, number>>
  conflicts: (SyncConflict & { pairId: string; title: string })[]
  syncedAt: string | null
}

const running = () =>
  new AppError(409, 'todoist_sync_running', 'A round is running; try again in a moment')

const noSync = () => new AppError(404, 'todoist_sync_not_found', 'The sync is not turned on')

const own = ({ teamId, userId, membership }: Owner) => ({ teamId, userId, membership })

/** Turns the sync on, only for what the preview showed. The first round follows. */
export async function startSync(
  owner: Owner,
  input: SyncChoice & { token: string },
  deps: TodoistDeps = {},
): Promise<SyncView> {
  await ready()
  const exists = () =>
    new AppError(409, 'todoist_sync_exists', 'Turn off the current sync before making another')

  if (await todoistSyncs().findOne(own(owner))) throw exists()
  const preview = await previewSync(owner, input, deps)

  if (preview.token !== input.token) {
    throw new AppError(409, 'todoist_preview_changed', 'Something changed; look at it again')
  }
  if (!preview.fits) {
    throw new AppError(409, 'todoist_too_many', 'My tasks has no room for these tasks')
  }
  const { subject } = await connected(owner, 'sync')
  const now = new Date(deps.now?.() ?? Date.now())
  const link: SyncLink = {
    _id: new ObjectId(),
    ...own(owner),
    subject,
    project: { id: preview.project.id, name: preview.project.name },
    listId: input.listId,
    state: 'active',
    problem: null,
    pairs: [],
    held: [],
    failures: 0,
    nextAt: now,
    syncedAt: null,
    createdAt: now,
  }

  await todoistSyncs()
    .insertOne(link)
    .catch(() => {
      throw exists()
    })
  // A disconnect that ran meanwhile did not see this sync: it does not outlive its authorization.
  await connected(owner, 'sync').catch(async (error: unknown) => {
    await todoistSyncs().deleteOne({ _id: link._id })
    throw error
  })
  logEvent('info', 'mexerica.todoist.sync_started', {})

  return viewOf(owner, link)
}

async function viewOf(owner: Owner, link: SyncLink): Promise<SyncView> {
  const waiting = link.pairs.filter((pair) => pair.conflicts?.length)
  const titles =
    waiting.length > 0 && tasksOn(owner)
      ? new Map((await readTasks(owner)).items.map((item) => [item.id, item.title]))
      : new Map<string, string>()
  const ended: SyncView['ended'] = {}

  for (const pair of link.pairs) {
    if (pair.ended) ended[pair.ended] = (ended[pair.ended] ?? 0) + 1
  }

  return {
    project: link.project,
    listId: link.listId,
    state: link.state,
    problem: link.problem,
    running: link.lease !== undefined && link.lease.until > new Date(),
    linked: link.pairs.filter((pair) => pair.state === 'linked').length,
    held: link.held,
    ended,
    conflicts: waiting.flatMap((pair) =>
      (pair.conflicts ?? []).map((conflict) => ({
        ...conflict,
        pairId: pair.id,
        title: titles.get(pair.localId) ?? '',
      })),
    ),
    syncedAt: link.syncedAt?.toISOString() ?? null,
  }
}

export async function syncOf(owner: Owner): Promise<SyncView | null> {
  await ready()
  const link = await todoistSyncs().findOne(own(owner))

  return link && viewOf(owner, link)
}

async function current(owner: Owner): Promise<SyncView> {
  const view = await syncOf(owner)

  if (!view) throw noSync()

  return view
}

/** Pausing takes effect before the next write of a round already running. */
export async function setPaused(owner: Owner, paused: boolean): Promise<SyncView> {
  await ready()
  // A project that was shared may hold what others wrote: it goes on only from a new preview.
  const filter = paused
    ? own(owner)
    : { ...own(owner), problem: { $ne: 'project_shared' as const } }
  const { matchedCount } = await todoistSyncs().updateOne(filter, {
    $set: paused
      ? { state: 'paused' }
      : { state: 'active', problem: null, failures: 0, nextAt: new Date(0) },
  })
  const view = await current(owner)

  if (matchedCount === 0) {
    throw new AppError(409, 'todoist_preview_needed', 'Turn the sync off and look at a new preview')
  }

  return view
}

export async function syncNow(owner: Owner, deps: TodoistDeps = {}): Promise<SyncView> {
  const before = await current(owner)

  if (before.state === 'paused') {
    throw new AppError(409, 'todoist_sync_paused', 'The sync is paused')
  }
  if (!(await runOne(own(owner), deps))) throw running()

  return current(owner)
}

/** Turns the sync off. Both sides keep every task; only the pairing is forgotten. */
export async function stopSync(owner: Owner): Promise<void> {
  await ready()
  const { deletedCount } = await todoistSyncs().deleteMany(own(owner))

  if (deletedCount === 0) throw noSync()
  logEvent('info', 'mexerica.todoist.sync_stopped', {})
}

/**
 * The person keeps one of the two versions they were shown. It becomes the only side that changed,
 * so the next round copies it over; newer edits make a new question instead of being lost.
 */
export async function resolveConflict(
  owner: Owner,
  input: { pairId: string; field: SyncField; token: string; keep: SyncSide },
): Promise<SyncView> {
  await ready()
  const { pairId, field, token, keep } = input
  const link = await todoistSyncs().findOne(own(owner))

  if (!link) throw noSync()
  const conflict = link.pairs
    .find((pair) => pair.id === pairId)
    ?.conflicts?.find((each) => each.field === field && each.token === token)

  if (!conflict) {
    throw new AppError(409, 'todoist_conflict_changed', 'The task changed again; look once more')
  }
  const dropped = keep === 'mexerica' ? conflict.todoist : conflict.mexerica
  const saved = await todoistSyncs().updateOne(
    {
      _id: link._id,
      $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date() } }],
      pairs: { $elemMatch: { id: pairId, conflicts: { $elemMatch: { field, token } } } },
    },
    {
      $set: { [`pairs.$[pair].base.${field}`]: hash(dropped), nextAt: new Date(0) },
      $pull: { 'pairs.$[pair].conflicts': { field } },
    } as never,
    { arrayFilters: [{ 'pair.id': pairId }] },
  )

  if (saved.matchedCount === 0) throw running()

  return current(owner)
}
