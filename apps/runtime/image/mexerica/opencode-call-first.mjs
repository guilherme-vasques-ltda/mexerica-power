// OpenCode 1.x asks about a call with an empty input, a moment before the update that says what it
// runs. OpenAB may relay the two in either order, and holds the update back while an answer is
// awaited, so the request has to carry the input itself.

const WAIT_MS = 1000

const isEmpty = (value) =>
  value !== null && typeof value === 'object' && Object.keys(value).length === 0

const withInput = (message, rawInput) => {
  const { params } = message

  return { ...message, params: { ...params, toolCall: { ...params.toolCall, rawInput } } }
}

/** Delivers the agent's messages; such a request takes its call's input, waiting for it if needed. */
export function openCodeCallFirst(deliver, waitMs = WAIT_MS) {
  const asked = new Map()
  // The calls still running. One of several calls asked for at once is asked about after its update.
  const running = new Map()
  const release = (key, rawInput = {}) => {
    const held = asked.get(key)
    if (!held) return
    asked.delete(key)
    clearTimeout(held.timer)
    deliver(withInput(held.message, rawInput))
  }
  const updated = (key, { title, status, rawInput }) => {
    if (status === 'completed' || status === 'failed') return void running.delete(key)
    const before = running.get(key)
    if (rawInput && !isEmpty(rawInput)) {
      // Two calls under one id: neither input can be told to be the one asked about.
      const same =
        !before ||
        (before.title === title && JSON.stringify(before.rawInput) === JSON.stringify(rawInput))
      running.set(key, { title, rawInput: same ? rawInput : {} })
    }
    if (asked.get(key)?.message.params.toolCall.title === title)
      release(key, running.get(key)?.rawInput)
  }

  return (message) => {
    const { sessionId, toolCall, update } = message.params ?? {}
    const key = JSON.stringify([sessionId, (toolCall ?? update)?.toolCallId])
    if (message.method === 'session/request_permission' && isEmpty(toolCall?.rawInput)) {
      const known = running.get(key)
      if (known && known.title === toolCall.title)
        return deliver(withInput(message, known.rawInput))
      release(key)
      asked.set(key, { message, timer: setTimeout(release, waitMs, key) })
      return
    }
    deliver(message)
    if (update?.sessionUpdate === 'tool_call_update') updated(key, update)
  }
}
