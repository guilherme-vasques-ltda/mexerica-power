const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function without(value: Record<string, unknown>, key: string): Record<string, unknown> {
  const { [key]: _left, ...rest } = value

  return rest
}

/**
 * A tool's result as the chat streams it: each picture keeps its type and `mimeType` and loses its
 * base64. The model has its own copy, no app draws this one, and the stored chat never keeps it.
 */
export function withoutImageData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutImageData)
  if (!isObject(value)) return value
  if (value.type === 'image') {
    const { data, source } = value

    // MCP's form, which Codex hands over as it is; then Claude's.
    if (typeof data === 'string') return without(value, 'data')
    if (isObject(source) && typeof source.data === 'string')
      return { ...without(value, 'source'), mimeType: source.media_type }
  }
  // A picture Codex generated: its base64 is the whole `result`.
  if ('revisedPrompt' in value && typeof value.result === 'string') return without(value, 'result')

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, withoutImageData(item)]),
  )
}
