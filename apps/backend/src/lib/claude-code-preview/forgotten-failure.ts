// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { liveAttachment } from '@/lib/agent/db/shared'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { sanitizeUpstreamErrorText } from './acp-refusal-notice'
import { parseSessionExecutionState } from './runtime-execution-snapshot'

import type { SessionExecutionState } from './runtime-execution-snapshot'
import type { AgentConversation } from '@/lib/agent/db/shared'

/** What to keep of a failed turn: the agent's own words, without secrets. */
export const reasonToKeep = (message: string): string =>
  redactSecretsSync(sanitizeUpstreamErrorText(message)).slice(0, 2_000)

/**
 * The state of a conversation whose failed session was forgotten. It has no epoch: clients drop
 * the pushes of an older epoch once they see a new one, and no runtime sent this.
 */
export function forgottenFailureState(conversation: object): SessionExecutionState | null {
  const stored = conversation as Pick<AgentConversation, 'claudeCodePreview' | 'forgottenFailure'>
  const { forgottenFailure: message } = stored

  // A backend that does not know the field can attach the next session and leave it behind.
  if (!message || liveAttachment(stored)) return null
  const {
    epoch: _epoch,
    revision: _revision,
    ...state
  } = parseSessionExecutionState({
    state: 'idle',
    schemaVersion: 2,
    phase: 'failed',
    label: 'Failed',
    actions: { send: true, cancel: false, steer: false },
    tools: [],
    lastOutcome: { error: { message } },
    epoch: 'forgotten',
    revision: 0,
  })

  return state
}
