import { validateToolArguments } from '@earendil-works/pi-ai'

export function anthropicActions(tools, invalid) {
  const calls = new Map()
  const ids = new Set()
  let bad = false
  const refuse = () => {
    bad = true
    invalid()
  }

  return (event) => {
    if (event.type === 'message_stop' && bad) throw new Error('Invalid Anthropic action')
    if (bad) return
    const { index } = event
    if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
      const { id, name, input } = event.content_block
      if (!id || !name || calls.has(index) || ids.has(id)) return refuse()
      ids.add(id)
      calls.set(index, { id, name, input, json: '', complete: false })
    }
    const call = calls.get(index)
    if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
      if (!call || call.complete) return refuse()
      call.json += event.delta.partial_json
    }
    if (event.type === 'content_block_stop' && call) {
      if (call.complete) return refuse()
      try {
        const args = call.json ? JSON.parse(call.json) : call.input
        if (!args || typeof args !== 'object' || Array.isArray(args)) return refuse()
        const tool = tools.find(({ name }) => name === call.name)
        if (tool) validateToolArguments(tool, { ...call, arguments: args })
      } catch {
        return refuse()
      }
      call.complete = true
    }
    if (event.type !== 'message_delta' || !event.delta.stop_reason) return
    const reason = event.delta.stop_reason
    if (
      reason === 'schema_enforcement_failed' ||
      (reason === 'tool_use' && calls.size === 0) ||
      (calls.size > 0 &&
        (reason !== 'tool_use' || [...calls.values()].some(({ complete }) => !complete)))
    )
      refuse()
  }
}
