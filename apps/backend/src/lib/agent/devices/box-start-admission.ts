// Mexerica (MEP-1570): who may start a Box is decided per caller, apart from the start itself.
// Each caller that asks to resume a Box signs in as a participant, with its own check or on its
// own authority. Right before the provider starts the machine, under the team's start lease, the
// start runs if one participant sharing it (a resume under way is shared by everyone who joins
// it) may start it: one on its own authority, or one whose check, read again now, still holds.
// A refusal is only ever the answer of the participants it weighed: one that joined after that
// asks once more, and the others never inherit it.
import { AsyncLocalStorage } from 'node:async_hooks'

import { AppError } from '@/lib/errors'

/** True while the start is still authorized; read fresh right before the machine starts. */
export type StartAdmission = () => Promise<boolean>

type Participant = { key: string; admit?: StartAdmission; start?: Promise<unknown> }

const own = new AsyncLocalStorage<Participant>()
const waiting = new Map<string, Set<Participant>>()
const weighed = new WeakMap<object, Set<Participant>>()

/** Called right before the provider start: throws `box_start_refused` when nobody may start it. */
export async function admitStart(): Promise<void> {
  const starter = own.getStore()

  if (!starter?.admit) return
  const sharing = [...(waiting.get(starter.key) ?? [])].filter(
    (p) => p === starter || (starter.start && p.start === starter.start),
  )

  if (sharing.some((p) => !p.admit)) return
  // One after another: the start follows the check that allowed it with no other read between.
  for (const p of sharing) if (await p.admit!().catch(() => false)) return
  const refusal = new AppError(
    403,
    'box_start_refused',
    'This start is no longer authorized, so the computer was not started.',
  )

  weighed.set(refusal, new Set(sharing))
  throw refusal
}

async function attempt<T>(p: Participant, resume: () => Promise<T>): Promise<T> {
  const set = waiting.get(p.key) ?? new Set()

  waiting.set(p.key, set.add(p))
  try {
    const start = own.run(p, resume)

    p.start = start

    return await start
  } finally {
    set.delete(p)
    if (set.size === 0 && waiting.get(p.key) === set) waiting.delete(p.key)
  }
}

/**
 * Resumes the Box `key` (its deviceId) for one caller: `admit` is its own check, none its own authority. A
 * refusal it was not weighed in (it joined a resume already decided) is asked once more.
 */
export async function resumeAdmitted<T>(
  key: string,
  admit: StartAdmission | undefined,
  resume: () => Promise<T>,
): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    const p: Participant = { key, ...(admit ? { admit } : {}) }

    try {
      return await attempt(p, resume)
    } catch (error) {
      const by = error instanceof AppError ? weighed.get(error) : undefined

      if (!by || by.has(p) || tries >= 3) throw error
    }
  }
}
