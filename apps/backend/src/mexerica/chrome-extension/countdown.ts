// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question before a send in the person's Chrome. Skyberga asks it on their computer when the
// work was asked for in a conversation where its session is open. Any other work goes on at once,
// as it does with an app from before this.
import { defaults, sessionOf } from './session-of'

import type { Call } from './session-of'

export type Sends = { what: 'form' | 'message' | 'other'; to: string | null }

/** True only when it may go out. Not knowing what was answered counts as no. */
export async function countDown(
  call: Call,
  sends: Sends,
  waitMs: number,
  deps = defaults,
): Promise<boolean> {
  const session = await sessionOf(call, 'countdown', deps)

  // In Skyberga's own chat a session may be open there, and the person would see no question.
  if (session === 'unreachable') return false
  if (!session) return true
  const { link, grant } = session

  return (await link.request('countdown', { grant, ...sends, waitMs }).catch(() => null)) === 'go'
}
