// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { hasUnsafeDraftText } from './autopilot-auto-policy'
import { turnOutsideRead } from './autopilot-turn-tools'
import { messageText } from './history-parts'

import type { SafetyRefusal } from './autopilot-deliver-safety'
import type { AutopilotDeliveryMode } from './autopilot-store'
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

/**
 * In `auto` mode, refuses when the task's last agent message fails those filters, or when its last
 * turn took in outside content (an attachment, the web, an MCP server, an unknown tool).
 */
export function autoQuestionGuard(
  messages: AgentMessage[],
  mode: AutopilotDeliveryMode,
): SafetyRefusal | undefined {
  if (mode !== 'auto') return
  const last = messages.at(-1)
  const question =
    last?.role === 'assistant'
      ? messageText({ id: last.messageId, role: last.role, parts: last.parts } as UIMessage)
      : ''

  if (!autoQuestionRefusal(question) && !turnOutsideRead(messages)) return

  return {
    ok: false,
    outcome: 'refused_policy',
    markStale: false,
    error: new AppError(
      403,
      'berga_autopilot_auto_unauthorized',
      'The task is waiting on a request that needs the person.',
    ),
  }
}
