import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'

import { NEXT_PROMPT_ENV, nextPromptText } from './policy'

const supportedTask = {
  agentRuntime: 'claude-code' as const,
  kind: { $ne: 'channel' as const },
  avatar: { $exists: false },
  external: { $exists: false },
  group: { $exists: false },
  archivedAt: { $exists: false },
}
const enabled = { mexericaNextPromptDisabled: { $ne: true } } as const
const suggestionPath = 'claudeCodePreviewContext.promptSuggestion'
const turnPath = 'claudeCodePreviewContext.promptSuggestionTurn'
const idPath = 'claudeCodePreviewContext.promptSuggestionId'

export const clearNextPromptFields = { [suggestionPath]: '', [turnPath]: '', [idPath]: '' } as const

export async function setNextPromptGeneration(
  sessionId: string,
  teamId: string,
  userId: string,
  generationEnabled: boolean,
) {
  const result = await agentConversations().updateOne(
    { sessionId, teamId, userId, ...supportedTask },
    generationEnabled
      ? { $unset: { mexericaNextPromptDisabled: '' } }
      : {
          $set: { mexericaNextPromptDisabled: true },
          $unset: clearNextPromptFields,
        },
  )

  return result.matchedCount === 1
}

export async function nextPromptRuntimeEnv(
  sessionId: string,
  teamId: string,
  options?: { bot?: boolean; agentRuntime?: string },
): Promise<Record<string, string>> {
  if (options?.bot) return { [NEXT_PROMPT_ENV]: '0' }
  if (options?.agentRuntime !== 'claude-code') return {}
  const conversation = await agentConversations().findOne(
    { sessionId, teamId },
    { projection: { mexericaNextPromptDisabled: 1 } },
  )

  return conversation?.mexericaNextPromptDisabled === true ? { [NEXT_PROMPT_ENV]: '0' } : {}
}

export async function openConversationPromptSuggestion(
  sessionId: string,
  teamId: string,
  turnKey: string,
) {
  await agentConversations().updateOne(
    {
      sessionId,
      teamId,
      ...supportedTask,
      ...enabled,
      'claudeCodePreviewContext.activeTurnKey': turnKey,
    },
    { $set: { [suggestionPath]: '', [turnPath]: turnKey, [idPath]: randomUUID() } },
  )
}

export async function setConversationPromptSuggestion(
  sessionId: string,
  teamId: string,
  turnKey: string,
  suggestion: string,
  openabSessionId?: string,
) {
  const text = nextPromptText(suggestion)

  if (!turnKey || !text) return
  await agentConversations().updateOne(
    {
      sessionId,
      teamId,
      ...supportedTask,
      ...enabled,
      [suggestionPath]: '',
      [turnPath]: turnKey,
      ...(openabSessionId ? { 'claudeCodePreview.openabSessionId': openabSessionId } : {}),
    },
    { $set: { [suggestionPath]: text } },
  )
}
