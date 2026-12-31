// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { forgetConversationPreviewSession } from '@/lib/agent/db'
import { logError, logEvent } from '@/lib/observability'
import { REQUIRED_MODEL_REFUSED, topicModelUnavailable } from '@/mexerica/bot-topics/model'

import { OpenAbConnectError } from './openab-acp-connect'
import { acpErrorCode, OpenAbRpcError } from './openab-acp-errors'
import { chatModelRefusal, codexAccountLookupFailed } from './plain-failure'
import { refusal } from './runtime-refusal'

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
 * Codex looks up the ChatGPT account's workspace as its session opens and before model requests,
 * and that lookup fails now and then (openai/codex#67205). Sends the prompt once more, unless
 * `mayResend` says the turn already said or ran something, so no tool can run twice.
 */
export async function resendIfAccountUnchecked<T>(
  send: () => Promise<T>,
  mayResend: () => Promise<boolean>,
  session: Pick<TeamSession, 'conversationId' | 'teamId'>,
): Promise<T> {
  try {
    return await send()
  } catch (error) {
    if (!codexAccountLookupFailed(error) || !(await mayResend())) throw error
    logEvent('warn', 'agent.chat.codex_account_resend', {
      team_id: session.teamId,
      session_id: session.conversationId,
    })

    return send()
  }
}

/**
 * What a failed prompt throws. The runtime's own busy rejection means another turn won the race
 * since admission was checked. A runtime before 0.1.62 keeps prompting a session its agent lost,
 * so every later message would fail the same way: forget it, and the next one opens a new session.
 */
export async function promptFailure(
  error: unknown,
  session: Pick<TeamSession, 'conversationId' | 'teamId' | 'openabSessionId'>,
  defaults?: RuntimeDefaults,
  putBack: (() => Promise<unknown>)[] = [],
): Promise<unknown> {
  const refused =
    error instanceof OpenAbRpcError &&
    (error.code === -32001 ||
      (error.kind
        ? error.kind === 'too_many_prompts'
        : error.code === -32000 && error.message.startsWith('Too many in-flight prompts')))

  if (refused || error instanceof OpenAbConnectError) {
    await restoreNotices(session, putBack)

    return refused ? refusal(error.message) : error
  }
  // The agent started for this prompt, or a recreated one, could not be put on the topic's model.
  if (error instanceof OpenAbRpcError && acpErrorCode(error) === REQUIRED_MODEL_REFUSED)
    return topicModelUnavailable()
  const incompatible = chatModelRefusal(error)

  if (incompatible) return incompatible
  // A failed write must not replace the agent's error; the next message forgets it again.
  if (agentLostSession(error))
    await forgetConversationPreviewSession(
      session.conversationId,
      session.teamId,
      session.openabSessionId,
      defaults,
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
