// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { hasUnsafeDraftText } from './autopilot-auto-policy'
import { outsideReadSince } from './autopilot-turn-tools'
import { messageText } from './history-parts'

import type { SafetyRefusal } from './autopilot-deliver-safety'
import type { GateDeps } from './autopilot-gate'
import type { AutopilotDeliveryMode } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

/**
 * The agent's last message is the question an autonomous reply would answer: it passes the same
 * secret, structure and risk filters as the draft, so a planted "may I deploy?" is never answered.
 */
export function autoQuestionRefusal(text: string): string | null {
  const question = text.trim()

  if (!question) return 'invalid_question'
  if (redactSecretsSync(question) !== question) return 'secret_detected'
  if (hasUnsafeDraftText(question)) return 'unsafe_agent_question'

  return null
}

const refusal: SafetyRefusal = {
  ok: false,
  outcome: 'refused_policy',
  markStale: false,
  error: new AppError(
    403,
    'berga_autopilot_auto_unauthorized',
    'The task is waiting on a request that needs the person.',
  ),
}

const loginWaitRefusal: SafetyRefusal = {
  ...refusal,
  error: new AppError(
    409,
    'berga_autopilot_todo_login_required',
    'The task is waiting on a request that needs the person.',
  ),
}

/**
 * In `auto` mode, refuses when the task's last agent message fails those filters, or when anything
 * since the owner's last message took in outside content (an attachment, the web, an MCP server,
 * a sub-agent, a networked shell command, an unknown tool, a colleague's kept answer). A span that cannot be read whole, from
 * that message on, refuses too.
 */
export async function autoDeliveryRefusal(
  gate: Pick<GateDeps, 'readOwnerSpan' | 'hasTodoLoginWait' | 'tookOthersAnswer'>,
  { userId, teamId }: Scope,
  sessionId: string,
  messages: AgentMessage[],
  mode: AutopilotDeliveryMode,
): Promise<SafetyRefusal | undefined> {
  if (mode !== 'auto') return
  if (await gate.hasTodoLoginWait(teamId, sessionId, userId).catch(() => true))
    return loginWaitRefusal
  const last = messages.at(-1)
  const question =
    last?.role === 'assistant'
      ? messageText({ id: last.messageId, role: last.role, parts: last.parts } as UIMessage)
      : ''

  if (autoQuestionRefusal(question)) return refusal
  const span = await gate.readOwnerSpan(userId, sessionId).catch(() => null)

  if (!span || outsideReadSince(span)) return refusal
  const since = span[0]?.createdAt ?? new Date(0)
  const colleague = await gate.tookOthersAnswer(sessionId, since).catch(() => true)

  return colleague ? refusal : undefined
}
