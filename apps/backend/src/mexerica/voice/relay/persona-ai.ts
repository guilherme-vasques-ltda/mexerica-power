import { liveAttachment } from '@/lib/agent/db/shared'
import { currentPick } from '@/lib/agent/thread-runtime'
import { isOpenAbProvider, runtimeLabel } from '@/lib/claude-code-preview/runtime-provider'

import type { AgentConversation } from '@/lib/agent/db'
import type { VoiceCall } from './chat'

/**
 * The two AIs of a call, which people take for one: the provider's model that hears and speaks, and
 * the agent and model the Bot does its work with. Read from the call and from the conversation, as
 * the model picker reads them; what is not known is left out, never guessed.
 */
export type CallAIs = { voice?: string; work?: string }

const MAKERS: Record<string, string> = { openai: 'OpenAI', google: 'Google' }
/** Agents whose name says nothing to a person: only their model is told. */
const UNNAMED = new Set(['mexerica-engine', 'custom'])
const SNAPSHOT = /-\d{4}-?\d{2}-?\d{2}$/u

/** A model id as a person says it: no path, no date, `5-6` as 5.6. */
export const spokenModel = (id: string) =>
  (id.split('/').at(-1) ?? id)
    .replace(SNAPSHOT, '')
    .replace(/(?<=\b\d{1,2})-(?=\d{1,2}\b)/gu, '.')
    .replace(/[-_]+/gu, ' ')
    .trim()

function workModel(conversation: AgentConversation) {
  const { model } = currentPick(conversation)

  if (!model) return
  const named = liveAttachment(conversation)
    ?.sessionConfig?.find(({ kind }) => kind === 'model')
    ?.options.find(({ value }) => value === model)?.name

  return named?.trim() || spokenModel(model)
}

export function callAIs(call: VoiceCall, conversation: AgentConversation): CallAIs {
  const maker = MAKERS[call.provider ?? '']
  const voice = [maker, call.model && spokenModel(call.model)].filter(Boolean).join(', ')
  const { agentRuntime } = conversation
  const agent =
    isOpenAbProvider(agentRuntime) && !UNNAMED.has(agentRuntime) ? runtimeLabel(agentRuntime) : ''
  const model = workModel(conversation)
  const work = [agent, model && `model ${model}`].filter(Boolean).join(', ')

  return { ...(voice ? { voice } : {}), ...(work ? { work } : {}) }
}
