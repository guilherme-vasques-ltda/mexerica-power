const countFields = new Set([
  'model',
  'input',
  'instructions',
  'tools',
  'tool_choice',
  'text',
  'reasoning',
  'parallel_tool_calls',
  'truncation',
])

export function containsResponsesMedia(input: unknown, includeImages = false) {
  const pending: unknown[] = [input]
  const seen = new WeakSet<object>()

  while (pending.length) {
    const value = pending.pop()

    if (
      typeof value === 'string' &&
      (/data:(?:application\/pdf|(?:audio|video)\/[^;,]+);base64,/iu.test(value) ||
        (includeImages && /data:image\/[^;,]+;base64,/iu.test(value)))
    )
      return true
    if (!value || typeof value !== 'object' || seen.has(value)) continue
    seen.add(value)
    const fields = value as Record<string, unknown>

    if (
      fields.type === 'input_file' ||
      fields.type === 'input_audio' ||
      fields.type === 'input_video' ||
      (includeImages && (fields.type === 'input_image' || fields.type === 'image')) ||
      'file_data' in fields ||
      'audio_url' in fields
    )
      return true
    for (const field of Object.values(fields)) pending.push(field)
  }

  return false
}

function functionTools(tools: unknown) {
  return (
    tools === undefined ||
    (Array.isArray(tools) &&
      tools.every(
        (tool: unknown) =>
          tool && typeof tool === 'object' && 'type' in tool && tool.type === 'function',
      ))
  )
}

export function statelessResponses(body: Record<string, unknown>) {
  return (
    body.store === false &&
    !('previous_response_id' in body) &&
    !('conversation' in body) &&
    !('background' in body) &&
    functionTools(body.tools)
  )
}

export function statelessResponsesCount(body: Record<string, unknown>) {
  if (
    !Array.isArray(body.input) ||
    !Object.keys(body).every((field) => countFields.has(field)) ||
    body.truncation !== 'disabled' ||
    !functionTools(body.tools)
  )
    return false
  const pending: unknown[] = [...body.input]

  while (pending.length) {
    const item = pending.pop()

    if (!item || typeof item !== 'object') continue
    const fields = item as Record<string, unknown>

    if (fields.type === 'input_video' || fields.type === 'item_reference') return false
    for (const child of Object.values(fields))
      if (child && typeof child === 'object') pending.push(child)
  }

  return true
}
