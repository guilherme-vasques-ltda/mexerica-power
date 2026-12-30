export function anthropicActions(invalid, pending) {
  const fragments = new Map()
  let sawAction = false
  let bad = false
  let stopReason
  const refuse = () => {
    bad = true
    invalid()
  }

  return (event) => {
    if (event.type === 'message_stop') {
      if (
        bad ||
        fragments.size > 0 ||
        (stopReason === 'tool_use' && !sawAction) ||
        (sawAction && ['max_tokens', 'model_context_window_exceeded'].includes(stopReason))
      ) {
        refuse()
        throw new Error('Invalid Anthropic action')
      }
      pending(false)
    }
    if (bad) return
    const { index } = event
    if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
      if (fragments.has(index)) return refuse()
      fragments.set(index, '')
      sawAction = true
      pending(true)
    }
    const json = fragments.get(index)
    if (
      event.type === 'content_block_delta' &&
      event.delta.type === 'input_json_delta' &&
      json !== undefined
    ) {
      fragments.set(index, json + event.delta.partial_json)
    }
    if (event.type === 'content_block_stop' && fragments.delete(index) && json) {
      try {
        JSON.parse(json)
      } catch {
        return refuse()
      }
    }
    if (event.type !== 'message_delta' || !event.delta.stop_reason) return
    stopReason = event.delta.stop_reason
    if (stopReason === 'schema_enforcement_failed') refuse()
  }
}
