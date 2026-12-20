import { generalAccessOf, isBot } from '@/lib/agent/db/access'

import type { AgentConversation } from '@/lib/agent/db/shared'

export const MAX_NEXT_PROMPT_LENGTH = 2000
export const NEXT_PROMPT_ENV = 'CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION'

export function nextPromptText(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_NEXT_PROMPT_LENGTH) return null

  return value.trim() || null
}

export function supportsNextPrompt(conversation: AgentConversation): boolean {
  return (
    conversation.agentRuntime === 'claude-code' &&
    conversation.kind !== 'channel' &&
    !isBot(conversation) &&
    !conversation.external &&
    !conversation.group &&
    !conversation.archivedAt
  )
}

export function nextPromptDetail(
  conversation: AgentConversation,
  viewerId: string,
  canReply: boolean,
  busy: boolean,
) {
  if (!supportsNextPrompt(conversation)) return { promptSuggestion: null }
  const generationEnabled = conversation.mexericaNextPromptDisabled !== true
  const promptSuggestion =
    canReply && !busy && generationEnabled
      ? nextPromptText(conversation.claudeCodePreviewContext?.promptSuggestion)
      : null

  return {
    promptSuggestion,
    nextPrompt: {
      version: 1 as const,
      generationEnabled,
      canManageGeneration: conversation.userId === viewerId,
      shared:
        generalAccessOf(conversation) !== 'none' ||
        Boolean(conversation.participantIds?.some((id) => id !== conversation.userId)),
      suggestionId: promptSuggestion
        ? (conversation.claudeCodePreviewContext?.promptSuggestionId ??
          String(conversation.activitySeq ?? 0))
        : null,
    },
  }
}
