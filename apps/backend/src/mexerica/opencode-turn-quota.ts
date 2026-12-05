import { conversationSettings } from '@/lib/agent/db/settings-history'

import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

/** OpenCode Go serves only its own models, so its allowance says nothing of a turn on another
 *  provider OpenCode is signed in to. Before a turn, it counts only when the conversation is
 *  known to run an OpenCode Go model; the meter still shows it either way. */
export function quotaSpentByTurn(
  quota: RuntimeQuota | undefined,
  conversation: Parameters<typeof conversationSettings>[0],
): RuntimeQuota | undefined {
  if (quota?.provider !== 'opencode' || quota.plan !== 'go') return quota
  const model = conversationSettings(conversation).model?.value

  return model?.startsWith('opencode-go/') ? quota : undefined
}
