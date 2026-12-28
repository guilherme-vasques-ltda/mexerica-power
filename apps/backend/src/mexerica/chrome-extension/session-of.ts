// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Skyberga session open for the request some work in Chrome follows, on the person's computer.
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

import { skybergaChatOf } from '../skyberga/chat-marker'
import { sameOwner } from '../skyberga/session-grant'
import { traceWork } from './request-trace'

import type { connect } from '../skyberga/wiring'

export type Call = { userId: string; teamId: string; sessionId: string }

export const defaults = {
  trace: traceWork,
  chat: skybergaChatOf,
  connect: (async (ctx, device) =>
    (await import('../skyberga/wiring')).connect(ctx, device)) as typeof connect,
}

/**
 * Null when there is none, or its app does not know what is asked of it. `unreachable`: it is
 * Skyberga's own chat, and its computer did not answer.
 */
export async function sessionOf(
  { userId, teamId, sessionId }: Call,
  knows: 'countdown' | 'openDownload',
  deps = defaults,
) {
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
      if (reply?.[knows] === true) return { link, grant }
    } catch {
      if (own) return 'unreachable'
    }
  }

  return null
}
