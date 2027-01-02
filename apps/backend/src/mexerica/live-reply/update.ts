/** The words of a chat post its agent is still writing, `at` characters into its text. */
export type PostDraftUpdate = {
  kind: 'post-draft'
  toolCallId: string
  channelId: string
  at: number
  text: string
  /** The whole text was written; the post itself is still to go out. */
  done?: true
}

/** What claude-agent-acp/post-draft.mjs stamps on a tool update, or null for any other one. */
export function postDraftUpdate(
  toolCallId: string,
  payload: Record<string, unknown>,
): PostDraftUpdate | null {
  const draft = (payload._meta as Record<string, unknown> | null | undefined)?.[
    'ai.mexerica/postDraft'
  ]

  if (!draft || typeof draft !== 'object') return null
  const { channelId, at, text, done } = draft as Record<string, unknown>

  return typeof channelId === 'string' && typeof at === 'number' && typeof text === 'string'
    ? {
        kind: 'post-draft',
        toolCallId,
        channelId,
        at,
        text,
        ...(done === true ? { done } : {}),
      }
    : null
}
