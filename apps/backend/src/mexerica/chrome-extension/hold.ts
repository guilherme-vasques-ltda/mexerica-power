// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The pause and the end of a Skyberga session in the person's Chrome. Both cut the calls going on for
// what the person asked for in the conversation of that session, helper jobs and Bots it handed work
// to included. Automations and other work of the person's Bots go on, in that conversation too. While
// paused nothing of it goes out. After the end, or a pause whose app is gone, only what the person
// asks for from then on does.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'

import { chromeLinks, redisStore } from './links'
import { traceWork } from './request-trace'
import { createSharedStops } from './shared-stops'
import { stoppedAt } from './stop-store'

import type { SendArgs } from './links'
import type { ExtensionCallResult } from './protocol'
import type { Trace } from './request-trace'
import type { StopKind } from './shared-stops'
import type { StopScope } from './stop-store'

type Call = { userId: string; through: string[] }
type Running = Call & { cancel: () => void; ended: Promise<unknown> }

/** The Desktop renews its pause, so one left by an app that quit stops refusing new requests. */
const LEASE_MS = 60_000
const HALT_WAIT_MS = 3000
/** The longest a call may take: past it, Chrome cannot still be at one nobody heard the end of. */
const LONGEST_CALL_MS = 180_000

/** The pauses in force, by id: a person may have the app open on two computers. */
const holds = new Map<string, StopScope & { lease: ReturnType<typeof setTimeout>; turn: number }>()
const running = new Set<Running>()
/** Calls that went out and never answered, and until when Chrome may still be at them. */
const unheard = new Map<Call, number>()
/** Sessions that ended a moment ago, for a call checked before that was written. */
const ends = new Map<string, StopScope & { at: number }>()

const refused = (error: string): ExtensionCallResult => ({ ok: false, code: 'stopped', error })
const PAUSED =
  'The person paused Skyberga. Nothing was sent to Chrome. Do not try again until they continue; then look at the page before going on.'
const UNKNOWN =
  'The server could not check whether the person paused this. Nothing was sent to Chrome. Try again in a moment.'
const ENDED =
  'The person ended this work in Chrome. Nothing was sent now, but earlier steps may have gone out. Do not try again: it only goes on if they ask for it in a new message.'

const covers = ({ userId, conversationId }: StopScope, call: Call) =>
  userId === call.userId && call.through.includes(conversationId)

/** Why this work may not use Chrome now, or null. */
function stopOf(call: Call, { at }: Trace, stop: number) {
  if ([...holds.values()].some((hold) => covers(hold, call))) return PAUSED
  const ended = [...ends.values()].some((end) => covers(end, call) && at <= end.at)

  return ended || (stop && at <= stop) ? ENDED : null
}

/** Sends one call to Chrome, unless the person paused or ended the work it belongs to. */
export async function callChrome(
  args: Omit<SendArgs, 'onSent' | 'cut'>,
): Promise<ExtensionCallResult> {
  const { userId } = args
  const trace = await traceWork(args.sessionId, userId)

  if (!trace) return chromeLinks().send(args)
  const { through } = trace
  const stop = await stoppedAt(userId, through)

  if (redisEnabled()) {
    const paused = await sharedStops()
      .paused(userId, through)
      .catch(() => null)

    if (paused !== false) return refused(paused ? PAUSED : UNKNOWN)
  }
  const why = stopOf({ userId, through }, trace, stop)

  if (why) return refused(why)
  let cut = false
  let cancelSent: (() => void) | undefined
  const ended = chromeLinks().send({
    ...args,
    cut: () => cut,
    onSent: (cancel) => {
      cancelSent = cancel
      if (cut) cancel()
    },
  })
  const cancel = () => {
    cut = true
    cancelSent?.()
  }
  const call = { userId, through, cancel, ended }

  running.add(call)
  try {
    const result = await ended

    // The hub answers with these for a panel that dropped or took too long. A handoff the person
    // ended says `stopped` too, and it does nothing on the page.
    if (
      cancelSent &&
      args.op !== 'handoff' &&
      (result.code === 'stopped' || result.code === 'timeout')
    )
      unheard.set(call, Date.now() + LONGEST_CALL_MS)

    return result
  } finally {
    running.delete(call)
  }
}

/** True once every call has ended, so no other step goes out; false when that could not be told. */
async function cutChrome(scope: StopScope, waitMs: number): Promise<boolean> {
  const calls = [...running].filter((call) => covers(scope, call))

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
  for (const [call, until] of unheard) if (until <= Date.now()) unheard.delete(call)

  return ended && ![...unheard.keys()].some((call) => covers(scope, call))
}

const keyOf = ({ userId, conversationId }: StopScope, id: string) =>
  JSON.stringify([userId, conversationId, id])

/** Whether the person paused again after the press numbered `turn`. */
export const pausedAfter = (scope: StopScope, id: string, turn: number) =>
  (holds.get(keyOf(scope, id))?.turn ?? 0) > turn

/** The pause `id` is no longer in force here. What it stopped is kept with the conversation. */
export function releaseChrome(scope: StopScope, id: string): void {
  const key = keyOf(scope, id)

  clearTimeout(holds.get(key)?.lease)
  holds.delete(key)
}

export function holdChrome(
  scope: StopScope,
  id: string,
  waitMs = HALT_WAIT_MS,
  leaseMs = LEASE_MS,
  turn = 0,
) {
  const latest = Math.max(turn, holds.get(keyOf(scope, id))?.turn ?? 0)

  releaseChrome(scope, id)
  const lease = setTimeout(() => releaseChrome(scope, id), leaseMs)

  lease.unref()
  holds.set(keyOf(scope, id), { ...scope, lease, turn: latest })

  return cutChrome(scope, waitMs)
}

export function endChrome(scope: StopScope, id: string, waitMs = HALT_WAIT_MS) {
  const key = keyOf(scope, id)

  releaseChrome(scope, id)
  ends.set(key, { ...scope, at: Date.now() })
  setTimeout(() => ends.delete(key), LEASE_MS).unref()

  return cutChrome(scope, waitMs)
}

export const hasEnded = (scope: StopScope, id: string) => ends.has(keyOf(scope, id))

let stops: ReturnType<typeof createSharedStops> | undefined

function sharedStops() {
  stops ??= createSharedStops({
    bus: tunnelBus(),
    store: redisStore,
    apply: ({ kind, scope, id, turn }) => stopHere(kind, scope, id, turn),
    leaseMs: LEASE_MS,
    waitMs: HALT_WAIT_MS + 1_000,
  })

  return stops
}

async function stopHere(kind: StopKind, scope: StopScope, id: string, turn: number) {
  if (kind === 'paused') return holdChrome(scope, id, undefined, undefined, turn)
  if (kind === 'ended') return endChrome(scope, id)
  releaseChrome(scope, id)

  return true
}

/** Hears the pauses pressed on other servers. */
export const hearChromeStops = async () => {
  if (!redisEnabled()) return
  await sharedStops()
    .listen()
    .catch((error: unknown) => logError('mexerica.chrome.stops_unheard', error))
}

/** Pauses, continues or ends on every server; true once none of that work is still going on. */
export const pressChromeStop = (kind: StopKind, scope: StopScope, id: string, turn = 0) =>
  redisEnabled()
    ? sharedStops()
        .press({ kind, scope, id, turn })
        // The work on this server stops anyway; what others have going on is not known.
        .catch(async () => {
          await stopHere(kind, scope, id, turn)

          return false
        })
    : stopHere(kind, scope, id, turn)

export async function pausedSince(scope: StopScope, id: string, turn: number): Promise<boolean> {
  if (pausedAfter(scope, id, turn)) return true
  const kept = redisEnabled() ? await sharedStops().stateOf(scope, id) : undefined

  return kept?.kind === 'paused' && kept.turn > turn
}

export const sessionEnded = async (scope: StopScope, id: string): Promise<boolean> =>
  hasEnded(scope, id) ||
  (redisEnabled() && (await sharedStops().stateOf(scope, id))?.kind === 'ended')

export function clearHoldsForTests(): void {
  for (const { lease } of holds.values()) clearTimeout(lease)
  holds.clear()
  running.clear()
  unheard.clear()
  ends.clear()
}
