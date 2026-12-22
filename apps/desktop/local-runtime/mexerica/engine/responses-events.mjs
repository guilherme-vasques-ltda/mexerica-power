function completedCall(item) {
  if (
    typeof item.call_id !== 'string' ||
    !/^call_[A-Za-z0-9_-]{1,59}$/u.test(item.call_id) ||
    typeof item.id !== 'string' ||
    !/^fc_[A-Za-z0-9_-]{1,61}$/u.test(item.id) ||
    (item.status !== undefined && item.status !== 'completed') ||
    typeof item.arguments !== 'string'
  )
    throw new Error('Invalid function call')
  const args = JSON.parse(item.arguments)

  if (!args || typeof args !== 'object' || Array.isArray(args))
    throw new Error('Invalid function arguments')

  return JSON.stringify([item.id, item.name, item.arguments])
}

export function responsesEvents() {
  const calls = new Map()
  const compactions = new Map()
  const slots = new Map()
  const finished = new Set()
  let completed = false

  return (event) => {
    if (completed) throw new Error('Event after response completed')
    if (event.type === 'response.output_item.added') {
      if (slots.has(event.output_index)) throw new Error('Duplicate response item')
      slots.set(event.output_index, event.item)
    }
    if (event.type === 'response.output_item.done') {
      const { item, output_index: index } = event
      const started = slots.get(index)

      if (!started || started.type !== item.type || started.id !== item.id || finished.has(index))
        throw new Error('Unmatched response item')
      finished.add(index)
      if (item.type === 'function_call') {
        const id = item.call_id

        if (started.call_id !== id || started.name !== item.name || calls.has(id))
          throw new Error('Conflicting function call')
        calls.set(id, completedCall(item))
      }
      if (item.type === 'compaction') {
        if (
          index !== 0 ||
          typeof item.id !== 'string' ||
          !/^cmp_[A-Za-z0-9_-]{1,60}$/u.test(item.id) ||
          typeof item.encrypted_content !== 'string' ||
          !item.encrypted_content
        )
          throw new Error('Invalid compaction item')
        compactions.set(index, item.encrypted_content)
      }
    }
    if (event.type === 'response.incomplete') throw new Error('Incomplete response')
    if (event.type !== 'response.completed') return
    const { status, output } = event.response

    if (
      status !== 'completed' ||
      !Array.isArray(output) ||
      finished.size !== output.length ||
      slots.size !== output.length
    )
      throw new Error('Invalid final response')
    const seen = new Set()
    let refused = false

    for (const [index, item] of output.entries()) {
      if (slots.get(index)?.id !== item.id || slots.get(index)?.type !== item.type)
        throw new Error('Unconfirmed response item')
      if (item.type === 'message') {
        refused ||= item.content.some((part) => part.type === 'refusal')
      } else if (item.type === 'function_call') {
        const id = item.call_id

        if (seen.has(id) || calls.get(id) !== completedCall(item))
          throw new Error('Unconfirmed function call')
        seen.add(id)
      } else if (item.type === 'compaction') {
        if (compactions.get(index) !== item.encrypted_content)
          throw new Error('Unconfirmed compaction item')
      } else if (item.type !== 'reasoning') {
        throw new Error('Unexpected response item')
      }
    }
    if (seen.size !== calls.size || (refused && seen.size > 0))
      throw new Error('Unexpected function call')
    completed = true
  }
}
