// Mexerica: apart from thread-delegation.ts, so that knowing a Job's id does not load the agent runtime.
import { createHash } from 'node:crypto'

import type { ThreadActor } from './thread-bridge'

/** A request key identifies one delegation, never the next unrelated task. */
export function delegationThreadId(actor: ThreadActor, requestId: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([actor.userId, actor.teamId, actor.sessionId, requestId]))
    .digest('hex')

  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}
