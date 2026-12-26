import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

// Older servers may only send the conversation that created it. A destination says nothing about origin.
export function generatedByBot(trigger: AgentTrigger) {
  return (
    trigger.source === 'agent' ||
    trigger.source === 'automation' ||
    (!trigger.source && Boolean(trigger.sourceContext?.sessionId))
  )
}
