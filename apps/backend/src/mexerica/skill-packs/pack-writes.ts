// Writing skills under their locks. A pack install, update or removal and the
// plain GitHub install or update on the Skills page hold the same lock on scope
// and name from before they check until their write ends, renewing it while
// they run; a server that stops lets it lapse within a lease.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { skillsBusy } from './locks'
import { packInstallOf, storedAsInstalled } from './provenance'

import type { Locks } from './locks'

import type { PackInstall, PackOrigin, Provenance } from './provenance'

export type LockTiming = { leaseMs: number; renewMs: number }

export const LOCK_TIMING: LockTiming = { leaseMs: 10 * 60 * 1000, renewMs: 30 * 1000 }

/** After a pack write's last renewal, how long before the Skills page may settle it itself. */
export const STALE_WRITE_MS = 60 * 60 * 1000

type WriteDeps = {
  origins: (scope: string) => Promise<PackOrigin[]>
  skillExists: (scope: string, name: string) => Promise<boolean>
  provenance: Provenance
  locks: Locks
  timing?: LockTiming
  /** Current ETags of one skill's files, for a local write to tell whether it changed any. */
  etags?: (scope: string, name: string) => Promise<Record<string, string>>
}

/**
 * Holds the named skills' locks until disposed; refuses when someone else holds
 * one. A renewal that finds a lock gone, or fails, stops renewing and extending:
 * the pack's record then stays unsettled until the write ends, and the Skills
 * page refuses the skill meanwhile.
 */
export async function holdSkills(
  scope: string,
  names: string[],
  deps: Pick<WriteDeps, 'locks' | 'timing'>,
  onRenew: (until: Date) => Promise<void> = async () => {},
): Promise<AsyncDisposable> {
  const { leaseMs, renewMs } = deps.timing ?? LOCK_TIMING
  const owner = randomUUID()

  if (!(await deps.locks.acquire(scope, names, owner, leaseMs))) throw skillsBusy()
  let lost = false
  const renew = async () => {
    if (lost) return
    try {
      const until = new Date(Date.now() + leaseMs)

      lost = !(await deps.locks.renew(scope, names, owner, leaseMs))
      if (!lost) await onRenew(until)
    } catch (error) {
      lost = true
      logError('mexerica.skill_packs.lock_renew_failed', error)
    }
    if (lost) clearInterval(timer)
  }
  const timer = setInterval(() => void renew(), renewMs)

  timer.unref()

  return {
    [Symbol.asyncDispose]: async () => {
      clearInterval(timer)
      await deps.locks.release(scope, names, owner)
    },
  }
}

type SettleDeps = Pick<WriteDeps, 'origins' | 'provenance' | 'skillExists'>

/**
 * Under the locks: settles a pack write another operation left unsettled once
 * it is surely over, and refuses the skills while it may still be running. A
 * write whose files were stored but whose origin was not stays unsettled and
 * keeps the skill refused, unless the skill was deleted since, or (for a pack
 * write, `takeOver`) the pack's earlier install still marks it, which the new
 * write then replaces, or the caller deletes the skill (`abandon`), which ends
 * that write for good. Returns the writes taken over.
 */
async function settleOthers(
  scope: string,
  names: string[],
  deps: SettleDeps,
  now: Date,
  takeOver = false,
  abandon = false,
): Promise<PackInstall[]> {
  const unsettled = await deps.provenance.unsettled(scope, names)

  if (unsettled.some(({ write }) => write!.until.getTime() + STALE_WRITE_MS > now.getTime()))
    throw skillsBusy()
  if (unsettled.length === 0) return []
  const origins = await deps.origins(scope)

  for (const { name, write } of unsettled)
    await deps.provenance.finish(scope, write!.opId, [name], origins)
  const taken: PackInstall[] = []

  for (const install of await deps.provenance.unsettled(scope, names)) {
    const origin = origins.find((o) => o.name === install.name)

    if (!(await deps.skillExists(scope, install.name)))
      await deps.provenance.forget(scope, [install.name])
    else if (takeOver && packInstallOf({ ...install, write: null }, origin)) taken.push(install)
    else if (!abandon) throw skillsBusy()
  }

  return taken
}

/**
 * Removes the named skills with `write`, holding them, after any earlier pack
 * write on them is settled; one abandoned half way is removed with them.
 */
export async function withSkillLocks<T>(
  scope: string,
  names: string[],
  deps: Pick<WriteDeps, 'origins' | 'provenance' | 'skillExists' | 'locks' | 'timing'>,
  write: () => Promise<T>,
  now: () => Date = () => new Date(),
): Promise<T> {
  await using _held = await holdSkills(scope, names, deps)

  await settleOthers(scope, names, deps, now(), false, true)

  return await write()
}

/**
 * Writes the named skills, each to its commit, as the pack's, under the mutation
 * id it passes to `write`. A skill the store records as written by it, stored
 * at its commit, is the pack's; any other keeps the mark it had.
 */
export async function writeAsPack<T>(
  scope: string,
  packId: string,
  commits: Record<string, string>,
  deps: WriteDeps,
  /** Gets the skills whose half-done pack write it replaces: their files are the pack's own. */
  write: (mutationId: string, repairs: string[]) => Promise<T>,
  requestMutationId?: string,
): Promise<T> {
  const names = Object.keys(commits)
  const opId = randomUUID()
  const mutationId = requestMutationId ?? `mexerica-skill-pack:${opId}`
  const { leaseMs } = deps.timing ?? LOCK_TIMING

  await using _held = await holdSkills(scope, names, deps, (until) =>
    deps.provenance.extend(scope, opId, names, until),
  )
  const since = new Date()

  const taken = await settleOthers(scope, names, deps, since, true)

  await deps.provenance.begin(
    scope,
    packId,
    { opId, mutationId, since, until: new Date(since.getTime() + leaseMs) },
    commits,
    await deps.origins(scope),
    taken.map((install) => install.write!.opId),
  )
  try {
    return await write(
      mutationId,
      taken.map((install) => install.name),
    )
  } finally {
    await deps.provenance.finish(scope, opId, names, await deps.origins(scope))
  }
}

/** Releases `held` after forgetting the pack's mark on every skill whose files changed. */
async function localWrite(
  scope: string,
  names: string[],
  deps: Pick<WriteDeps, 'provenance' | 'etags'>,
  held: AsyncDisposable,
): Promise<AsyncDisposable> {
  const etags = deps.etags ?? (async () => ({}))
  const before = await Promise.all(names.map((name) => etags(scope, name)))

  return {
    [Symbol.asyncDispose]: async () => {
      try {
        const after = await Promise.all(names.map((name) => etags(scope, name)))

        await deps.provenance.forget(
          scope,
          names.filter((_, i) => !storedAsInstalled(before[i]!, after[i]!)),
        )
      } finally {
        await held[Symbol.asyncDispose]()
      }
    },
  }
}

/**
 * For the plain GitHub install and update on the Skills page: holds the skills
 * for the whole write, and refuses a pack's skill, so none moves to a commit the
 * pack did not offer and review, and none is written while a pack writes it.
 * A `local` write (a file edited or deleted on the Skills page) takes the pack's
 * skill instead: when it ends, a skill whose files it changed, even in part, is
 * no longer the pack's, and one it left as it was keeps the pack's mark.
 * Deleting the whole skill (`abandon`) also ends a pack write left half way.
 */
export async function holdPlainSkills(
  scope: string,
  names: string[],
  deps: Pick<WriteDeps, 'origins' | 'locks' | 'timing' | 'provenance' | 'skillExists' | 'etags'>,
  enabled: () => boolean,
  now: () => Date = () => new Date(),
  local?: { abandon: boolean },
): Promise<AsyncDisposable> {
  if (!enabled() || names.length === 0) return { [Symbol.asyncDispose]: async () => {} }
  const held = await holdSkills(scope, names, deps)

  try {
    await settleOthers(scope, names, deps, now(), false, local?.abandon)
    if (local) return await localWrite(scope, names, deps, held)
    const managed = (await deps.origins(scope)).find((o) => o.packId && names.includes(o.name))

    if (managed)
      throw new AppError(
        409,
        'skill_pack_managed',
        `${managed.name} came from a skill pack; update or remove it from Skill packs`,
      )
  } catch (error) {
    await held[Symbol.asyncDispose]()
    throw error
  }

  return held
}
