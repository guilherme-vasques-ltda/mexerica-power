// Live voice calls while this server stops (MEP-2656): they go on until shortly before the end, then
// each is told it is ending. New ones are taken for as long as requests may still arrive here.
import { liveCallCount } from '@/mexerica/voice/live-calls'
import { CALL_NOTICE_SECONDS } from '@/mexerica/voice/relay/call-options'

const POLL_MS = 250
/** A call ends on its next tick after the notice. */
const LAST_TICK_MS = 1_000

let ending = false

export const callsEnding = () => ending

type Clock = { now: () => number; sleep: (ms: number) => Promise<unknown> }

/** `graceMs`: how long requests still arrive; `untilMs`: when the calls left must be over. */
export async function endCallsForRestart(
  graceMs: number,
  untilMs: number,
  { now, sleep }: Clock = { now: Date.now, sleep: (ms) => Bun.sleep(ms) },
): Promise<void> {
  const start = now()
  const noticeAt = start + Math.max(0, untilMs - CALL_NOTICE_SECONDS * 1_000)
  const overAt = noticeAt + CALL_NOTICE_SECONDS * 1_000 + LAST_TICK_MS

  while (now() < noticeAt && (liveCallCount() > 0 || now() < start + graceMs)) await sleep(POLL_MS)
  ending = true
  while (now() < overAt && liveCallCount() > 0) await sleep(POLL_MS)
}
