/**
 * The words of a `channel_post` while the model is still writing them. Claude Code streams a
 * tool's input piece by piece, but the adapter passes on only whole arguments, so a chat waited
 * for the last word of `text`. Reads each piece once and returns the update to send, if any: at
 * most one every 100 ms, and the last as soon as `text` closes.
 */
export function nuphosPostDraft(stream, now = Date.now()) {
  if (stream.name !== 'mcp__nuphos-tools__channel_post') return undefined
  const json = stream.partialJson
  const draft = (stream.nuphosDraft ??= { next: 0, at: 0, pending: '', sentAt: 0 })

  if (draft.over) return undefined
  if (draft.channelId === undefined) {
    // Only the plain arguments may come before `text`; in any other order the post shows whole.
    const head =
      /^\s*\{(?:\s*"(?:label|channelId)"\s*:\s*"(?:[^"\\]|\\.)*"\s*,)*\s*"text"\s*:\s*"/.exec(json)
    const channel = head && /"channelId"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(head[0])

    if (!channel) return undefined
    draft.channelId = JSON.parse(channel[1])
    draft.next = head[0].length
  }
  const from = draft.next

  while (draft.next < json.length && json[draft.next] !== '"') {
    const length = json[draft.next] !== '\\' ? 1 : json[draft.next + 1] === 'u' ? 6 : 2

    if (draft.next + length > json.length) break
    draft.next += length
  }
  draft.over = json[draft.next] === '"'
  draft.pending += JSON.parse(`"${json.slice(from, draft.next)}"`)
  // Half of a character outside the basic plane waits for its other half.
  const whole = /[\uD800-\uDBFF]$/.test(draft.pending) ? draft.pending.slice(0, -1) : draft.pending

  if (!draft.over && (!whole || now - draft.sentAt < 100)) return undefined
  const { at } = draft

  draft.pending = draft.pending.slice(whole.length)
  draft.at += whole.length
  draft.sentAt = now

  return {
    sessionUpdate: 'tool_call_update',
    toolCallId: stream.id,
    _meta: {
      'ai.mexerica/postDraft': {
        channelId: draft.channelId,
        at,
        text: whole,
        ...(draft.over ? { done: true } : {}),
      },
    },
  }
}

export function patchClaudePostDraft(source) {
  const anchor = 'export function streamEventToAcpNotifications('
  if (source.split(anchor).length !== 2) throw new Error('Expected one Claude stream event reader.')

  return `${nuphosPostDraft.toString()}
export function streamEventToAcpNotifications(message, sessionId, ...rest) {
    const { event } = message;
    const stream = event.type === "content_block_delta" && !message.parent_tool_use_id
        ? rest[3]?.streamedToolInputs?.get("")?.get(event.index)
        : undefined;
    const notifications = nuphosStreamEventToAcpNotifications(message, sessionId, ...rest);
    const update = stream && nuphosPostDraft(stream);
    return update ? [...notifications, { sessionId, update }] : notifications;
}
${source.replace(anchor, () => 'function nuphosStreamEventToAcpNotifications(')}`
}
