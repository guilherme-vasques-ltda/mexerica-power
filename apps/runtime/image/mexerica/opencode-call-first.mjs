// OpenCode 1.x asks about a call with an empty input, a moment before the update that says what it
// runs. OpenAB passes nothing on while an answer is awaited, so whoever decides would never see it.

const WAIT_MS = 1000

const isEmpty = (value) =>
  value !== null && typeof value === 'object' && Object.keys(value).length === 0

/** Delivers the agent's messages in order, except that such a request waits for its call's update. */
export function openCodeCallFirst(deliver, waitMs = WAIT_MS) {
  const asked = new Map()
  const release = (key) => {
    const held = asked.get(key)
    if (!held) return
    asked.delete(key)
    clearTimeout(held.timer)
    deliver(held.message)
  }

  return (message) => {
    const { sessionId, toolCall, update } = message.params ?? {}
    if (message.method === 'session/request_permission' && isEmpty(toolCall?.rawInput)) {
      const key = JSON.stringify([sessionId, toolCall.toolCallId])
      release(key)
      asked.set(key, { message, timer: setTimeout(release, waitMs, key) })
      return
    }
    deliver(message)
    if (update?.sessionUpdate === 'tool_call_update')
      release(JSON.stringify([sessionId, update.toolCallId]))
  }
}
