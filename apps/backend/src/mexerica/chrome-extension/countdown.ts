// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The seconds before a send in the person's Chrome. Skyberga shows them on their computer, with
// Cancel, when the work was asked for in a conversation where its session is open. Any other work
// goes on at once, as it does with an app from before this.
import { defaults, sessionOf } from './session-of'

import type { Call } from './session-of'

export type Sends = { what: 'form' | 'message' | 'other'; to: string | null }

/** True only when it may go out. Not knowing how the countdown ended counts as no. */
export async function countDown(call: Call, sends: Sends, deps = defaults): Promise<boolean> {
  const session = await sessionOf(call, 'countdown', deps)

  // In Skyberga's own chat a session may be open there, and the person would see no countdown.
  if (session === 'unreachable') return false
  if (!session) return true
  const { link, grant } = session

  return (await link.request('countdown', { grant, ...sends }).catch(() => null)) === 'go'
}
