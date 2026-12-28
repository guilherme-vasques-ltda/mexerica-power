// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type SessionViewSelection = {
  teamId: string | undefined
  sessionId: string | null
  channel: boolean | undefined
  companionId?: string
  readOnly: boolean
}
export type RetainedSessionViews = {
  teamId?: string
  agent?: { sessionId: string | null; readOnly: boolean }
  channelId?: string
}

/** The two kinds of conversation are independent mounted views, not alternatives. */
export function retainSessionViews(
  previous: RetainedSessionViews,
  selection: SessionViewSelection,
): RetainedSessionViews {
  let base = previous.teamId === selection.teamId ? previous : { teamId: selection.teamId }

  // Hand the session off before its other composer mounts. Its cleanup flushes even
  // the last un-debounced edit, and expanding mounts a fresh editor for that draft.
  if (selection.companionId && base.agent?.sessionId === selection.companionId)
    base = { teamId: base.teamId, channelId: base.channelId }
  if (selection.companionId && selection.companionId === selection.sessionId) return base

  if (!selection.teamId || selection.channel === undefined) return base
  if (selection.channel) {
    if (!selection.sessionId || base.channelId === selection.sessionId) return base

    return { ...base, channelId: selection.sessionId }
  }
  if (base.agent?.sessionId === selection.sessionId && base.agent.readOnly === selection.readOnly)
    return base

  return { ...base, agent: { sessionId: selection.sessionId, readOnly: selection.readOnly } }
}
