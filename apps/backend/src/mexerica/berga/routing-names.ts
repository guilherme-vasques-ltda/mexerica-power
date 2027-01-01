// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { runtimeLabel } from '@/lib/claude-code-preview/runtime-provider'

import type { AiName } from './routing-choice'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

/** The agent and the computer apart, so the app can join them in the person's language. */
export const nameOf = (instance: RuntimeInstance): AiName => ({
  agent: runtimeLabel(instance.provider),
  ...(instance.local?.agentLabel ? { account: instance.local.agentLabel } : {}),
  ...(instance.local ? { computer: instance.local.deviceLabel } : {}),
})
