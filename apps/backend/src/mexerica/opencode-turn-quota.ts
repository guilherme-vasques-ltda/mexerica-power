import { conversationSettings } from '@/lib/agent/db/settings-history'

import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

/** OpenCode Go serves only its own models, so its allowance says nothing of a turn on another
 *  provider OpenCode is signed in to. It counts for a turn only when the conversation is known
 *  to run an OpenCode Go model there; an agent a conversation would move to runs a model not
 *  known yet, so it is never passed over for it. The meter still shows it either way. */
export function quotaSpentByTurn(
  quota: RuntimeQuota | undefined,
  conversation?: Parameters<typeof conversationSettings>[0],
): RuntimeQuota | undefined {
  // An OpenRouter key's reading is for the meter only, never a reason to move a turn.
  if (quota?.source === 'openrouter') return undefined
  if (quota?.provider !== 'opencode' || quota.plan !== 'go') return quota
  const model = conversation && conversationSettings(conversation).model?.value

  return model?.startsWith('opencode-go/') ? quota : undefined
}
