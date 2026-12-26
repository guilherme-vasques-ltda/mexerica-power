// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The seconds before a send in the person's Chrome. Skyberga shows them on their computer, with
// Cancel, when the work was asked for in a conversation where its session is open. Any other work
// goes on at once, as it does with an app from before this.
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

import { skybergaChatOf } from '../skyberga/chat-marker'
import { sameOwner } from '../skyberga/session-grant'
import { traceWork } from './request-trace'

import type { connect } from '../skyberga/wiring'

type Call = { userId: string; teamId: string; sessionId: string }
export type Sends = { what: 'form' | 'message' | 'other'; to: string | null }

const defaults = {
  trace: traceWork,
  chat: skybergaChatOf,
  connect: (async (ctx, device) =>
    (await import('../skyberga/wiring')).connect(ctx, device)) as typeof connect,
}

/** True only when it may go out. Not knowing how the countdown ended counts as no. */
export async function countDown(call: Call, sends: Sends, deps = defaults): Promise<boolean> {
  const { userId, teamId, sessionId } = call
  const trace = await deps.trace(sessionId, userId)

  for (const id of trace?.through ?? []) {
    const own = await deps.chat(id)

    try {
      const link = await deps.connect(
        { userId, teamId, sessionId: id, locale: 'en' },
        own?.deviceId,
      )
      const reply = (await link?.request('status')) as Record<string, unknown> | null | undefined
      const grant = reply?.grant

      if (!link || !isSkybergaGrant(grant) || !sameOwner(link.owner, grant)) continue
      if (reply?.countdown !== true) continue

      return (await link.request('countdown', { grant, ...sends }).catch(() => null)) === 'go'
    } catch {
      // In Skyberga's own chat a session may be open there, and the person would see no countdown.
      if (own) return false
    }
  }

  return true
}
