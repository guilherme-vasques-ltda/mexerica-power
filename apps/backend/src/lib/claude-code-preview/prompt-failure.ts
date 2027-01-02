// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { forgetConversationPreviewSession } from '@/lib/agent/db'
import { logError } from '@/lib/observability'
import { REQUIRED_MODEL_REFUSED, topicModelUnavailable } from '@/mexerica/bot-topics/model'

import { reasonToKeep } from './forgotten-failure'
import { OpenAbConnectError } from './openab-acp-connect'
import { acpErrorCode, OpenAbRpcError } from './openab-acp-errors'
import {
  chatModelRefusal,
  codexAccountLookupFailed,
  historyBeyondCompaction,
  userSetupFailure,
} from './plain-failure'
import { refusal } from './runtime-refusal'
import { parseSessionConfigOptions } from './session-config-options'

import type { OpenAbAcpClient } from './openab-acp-client'
import type { RuntimeDefaults } from './openab-acp-session'
import type { TeamSession } from './team-openab-runtime'

/** claude-agent-acp's plain "Session not found", which the ACP SDK relays under -32603. */
const SESSION_NOT_FOUND = /(?:^|\n)> Session not found$/u

/**
 * The agent answered that it does not hold the session: ACP's "resource not found", or
 * claude-agent-acp's "Session not found". The gateway's own -32002 ("Not initialized") is about
 * the transport, so a -32002 must carry the agent's wording too.
 */
export function agentLostSession(error: unknown): boolean {
  if (!(error instanceof OpenAbRpcError)) return false
  if (acpErrorCode(error) === -32002) return error.message.includes('Resource not found')

  return SESSION_NOT_FOUND.test(error.message)
}

/**
 * A connection failure on a model the user added themselves (Custom, OpenAI-compatible) is their
 * endpoint's: mark it, so it is logged as a warning. The session says which model it runs.
 */
async function markOwnEndpointDown(
  error: unknown,
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions'> | undefined,
  openabSessionId: string,
): Promise<void> {
  if (!client || !(error instanceof Error) || userSetupFailure(error) !== 'provider_unreachable')
    return
  try {
    const { configOptions } = await client.getSessionConfigOptions(openabSessionId)
    const model = parseSessionConfigOptions(configOptions).find((option) => option.kind === 'model')

    if (model?.currentValue.startsWith('nuphos-custom/'))
      Object.assign(error, { ownEndpointDown: true })
  } catch {
    // Unknown model: the failure stays an error.
  }
}

/**
 * What a failed prompt throws. The runtime's own busy rejection means another turn won the race
 * since admission was checked. A runtime before 0.1.62 keeps prompting a session its agent lost,
 * and a history too large to compact never gets smaller, so every later message would fail the same
 * way: forget the session, and the next one opens a new one from the recent history.
 */
export async function promptFailure(
  error: unknown,
  session: Pick<TeamSession, 'conversationId' | 'teamId' | 'openabSessionId'> &
    Partial<Pick<TeamSession, 'client'>>,
  defaults?: RuntimeDefaults,
  putBack: (() => Promise<unknown>)[] = [],
): Promise<unknown> {
  await markOwnEndpointDown(error, session.client, session.openabSessionId)
  const refused =
    error instanceof OpenAbRpcError &&
    (error.code === -32001 ||
      (error.kind
        ? error.kind === 'too_many_prompts'
        : error.code === -32000 && error.message.startsWith('Too many in-flight prompts')))

  if (refused || error instanceof OpenAbConnectError || codexAccountLookupFailed(error)) {
    await restoreNotices(session, putBack)

    return refused ? refusal(error.message, error.reason) : error
  }
  // The agent started for this prompt, or a recreated one, could not be put on the topic's model.
  if (error instanceof OpenAbRpcError && acpErrorCode(error) === REQUIRED_MODEL_REFUSED)
    return topicModelUnavailable()
  const incompatible = chatModelRefusal(error)

  if (incompatible) return incompatible
  // A failed write must not replace the agent's error; the next message forgets it again.
  if (agentLostSession(error) || historyBeyondCompaction(error))
    await forgetConversationPreviewSession(
      session.conversationId,
      session.teamId,
      session.openabSessionId,
      defaults,
      reasonToKeep((error as Error).message),
    ).catch((writeError: unknown) => {
      logError('agent.openab_session.forget_failed', writeError, {
        team_id: session.teamId,
        session_id: session.conversationId,
        openab_session_id: session.openabSessionId,
      })
    })

  return error
}

export async function restoreNotices(
  session: Pick<TeamSession, 'conversationId' | 'teamId'>,
  putBack: (() => Promise<unknown>)[],
): Promise<void> {
  await Promise.all(putBack.map(async (restore) => restore())).catch((writeError: unknown) => {
    logError('agent.openab_session.restore_notices_failed', writeError, {
      team_id: session.teamId,
      session_id: session.conversationId,
    })
  })
}
