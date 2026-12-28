import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'

import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

/** How long the shared connection has to answer before the caller opens one of its own. */
const SHARED_ANSWER_MS = 1_500

/**
 * A session's state asked over the control connection already up, which spares each message the
 * round trips of opening one. Undefined when none is up or it did not answer: only the runtime's
 * own refusal is thrown.
 */
export async function sharedSessionState(
  teamId: string,
  endpoint: TeamRuntimeEndpoint,
  sessionId: string,
): Promise<Record<string, unknown> | undefined> {
  const client = await controlRegistry.live(teamId, endpoint)

  if (!client) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      client.getSessionExecutionState(sessionId),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), SHARED_ANSWER_MS)
      }),
    ])
  } catch (error) {
    if (error instanceof OpenAbRpcError) throw error

    return undefined
  } finally {
    clearTimeout(timer)
  }
}
