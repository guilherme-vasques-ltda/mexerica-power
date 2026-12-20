import type { DelegateStore, DelegateWait } from './berga-delegate-store'

/** Confirmations one call may give, of every kind together. */
export const CONFIRMS_PER_CALL = 3
/** How long a request waits for its answer. */
export const CONFIRM_WAIT_MS = 45_000
/** How often the turn that asked looks for the call's answer. */
export const CONFIRM_LOOK_MS = 250

export type ConfirmDeps = {
  /** What waits for a call's yes, wherever that call runs. */
  waits: DelegateStore
  now: () => Date
  waitMs: number
  lookMs: number
}

/**
 * Asks the person, through the call that holds the permission, to confirm one thing the server
 * wrote down, and uses their yes once (berga-delegate-store.ts). `unasked` when something else
 * waits or the call confirmed its few; `refused` on a no, silence, or the call or the permission
 * ending; `lapsed` when the yes came and the permission no longer held for it.
 */
export async function confirmByVoice(
  deps: ConfirmDeps,
  userId: string,
  call: { id: string; teamId: string },
  asked: Omit<DelegateWait, 'until' | 'answer'>,
): Promise<'confirmed' | 'lapsed' | 'refused' | 'unasked'> {
  const wait = { ...asked, until: new Date(deps.now().getTime() + deps.waitMs) }

  if (!(await deps.waits.ask(userId, call, wait, CONFIRMS_PER_CALL, deps.now()))) return 'unasked'
  let answer: boolean | undefined

  while (answer === undefined) {
    await Bun.sleep(deps.lookMs)
    const seen = await deps.waits.read(userId, call.id, deps.now()).catch(() => null)

    // Gone, replaced or out of time is a no: the call ended, or the permission did.
    answer = seen?.waitId === wait.waitId ? seen.answer : false
  }
  // Used once, in one write that holds only while the permission is still this call's, for this
  // Bot: taken back, lapsed or another call's by now is a no, on whichever server this runs.
  const used = answer && (await deps.waits.use(userId, call, wait, CONFIRMS_PER_CALL, deps.now()))

  if (!used) await deps.waits.drop(userId, wait.waitId).catch(() => undefined)

  return used ? 'confirmed' : answer ? 'lapsed' : 'refused'
}
