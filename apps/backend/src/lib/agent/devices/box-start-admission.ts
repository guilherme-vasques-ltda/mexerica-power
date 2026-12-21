// Mexerica (MEP-1570): a start asked on someone's behalf carries the check that authorized it
// down to the provider start, where it runs again under the team's start lease. A start it
// refuses reserves and starts nothing. Only the caller that set the check is bound by it: a
// caller that joined a resume another one refused starts it again on its own authority.
import { AsyncLocalStorage } from 'node:async_hooks'

import { AppError } from '@/lib/errors'

/** True while the start is still authorized; read fresh right before the machine starts. */
export type StartAdmission = () => Promise<boolean>

const admissions = new AsyncLocalStorage<StartAdmission>()
const refusedBy = new WeakMap<object, StartAdmission>()

/** Called right before the provider start: throws `box_start_refused` when the check says no. */
export async function admitStart(): Promise<void> {
  const admit = admissions.getStore()

  if (!admit || (await admit().catch(() => false))) return
  const refusal = new AppError(
    403,
    'box_start_refused',
    'This start is no longer authorized, so the computer was not started.',
  )

  refusedBy.set(refusal, admit)
  throw refusal
}

function run<T>(admit: StartAdmission | undefined, start: () => Promise<T>): Promise<T> {
  return admit ? admissions.run(admit, start) : admissions.exit(start)
}

/**
 * Runs a resume bound by `admit` (none: the caller's own authority). When the resume it got was
 * refused by another caller's check (it joined one already under way), it asks once more.
 */
export async function resumeAdmitted<T>(
  admit: StartAdmission | undefined,
  start: () => Promise<T>,
): Promise<T> {
  try {
    return await run(admit, start)
  } catch (error) {
    const by = error instanceof AppError ? refusedBy.get(error) : undefined

    if (!by || by === admit) throw error

    return run(admit, start)
  }
}
