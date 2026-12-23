// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The pause of Skyberga in the person's Chrome: it cuts every call going on for that person
// and refuses new ones until it is released. A helper job or a Bot in a group works in the same Chrome
// under a conversation of its own, so the pause is of the person and not of one conversation.
import { dispatchExtensionCall } from './hub'

import type { ExtensionCallResult } from './protocol'

type Running = { cancel: () => void; ended: Promise<unknown> }

/** The Desktop renews a hold while Skyberga is paused, so one left by an app that quit ends alone. */
const LEASE_MS = 60_000
const HALT_WAIT_MS = 3000
/** The longest a call may take: past it, Chrome cannot still be at one nobody heard the end of. */
const LONGEST_CALL_MS = 180_000

const holds = new Map<string, ReturnType<typeof setTimeout>>()
const running = new Map<string, Set<Running>>()
/** People with a call that went out and never answered, and until when Chrome may still be at it. */
const unheard = new Map<string, number>()

/** Sends one call to Chrome, unless the person paused. */
export async function callChrome(
  args: Omit<Parameters<typeof dispatchExtensionCall>[0], 'onSent'>,
): Promise<ExtensionCallResult> {
  const { userId } = args

  if (holds.has(userId)) {
    return {
      ok: false,
      code: 'stopped',
      error:
        'The person paused Skyberga. Nothing was sent to Chrome. Do not try again until they continue; then look at the page before going on.',
    }
  }
  let cancel: (() => void) | undefined
  const ended = dispatchExtensionCall({
    ...args,
    onSent: (cut) => {
      cancel = cut
    },
  })

  if (!cancel) return ended
  const calls = running.get(userId) ?? new Set()
  const call = { cancel, ended }

  running.set(userId, calls.add(call))
  try {
    const result = await ended

    // The hub answers with these for a panel that dropped or took too long. A handoff the person
    // ended says `stopped` too, and it does nothing on the page.
    if (args.op !== 'handoff' && (result.code === 'stopped' || result.code === 'timeout'))
      unheard.set(userId, Date.now() + LONGEST_CALL_MS)

    return result
  } finally {
    calls.delete(call)
    if (calls.size === 0) running.delete(userId)
  }
}

/** True once every call has ended, so no other step goes out; false when that could not be told. */
export async function holdChrome(userId: string, waitMs = HALT_WAIT_MS): Promise<boolean> {
  const lease = setTimeout(() => holds.delete(userId), LEASE_MS)

  lease.unref()
  clearTimeout(holds.get(userId))
  holds.set(userId, lease)
  const calls = [...(running.get(userId) ?? [])]

  for (const { cancel } of calls) cancel()
  let timer: ReturnType<typeof setTimeout> | undefined
  const ended = await Promise.race([
    Promise.all(calls.map((call) => call.ended)).then(() => true),
    new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), waitMs)
    }),
  ])

  clearTimeout(timer)
  // The call that just ended says how a moment later.
  await Promise.resolve()

  return ended && (unheard.get(userId) ?? 0) <= Date.now()
}

export function releaseChrome(userId: string): void {
  clearTimeout(holds.get(userId))
  holds.delete(userId)
}

export function clearHoldsForTests(): void {
  for (const lease of holds.values()) clearTimeout(lease)
  holds.clear()
  running.clear()
  unheard.clear()
}
