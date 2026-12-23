export function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string' && value.length < 12_000) {
    try {
      value = JSON.parse(value)
    } catch {
      return
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
}

/** The tool's own payload, whether it arrived structured, as its one text block or bare. */
export function payloadOf(output: unknown): Record<string, unknown> | undefined {
  const outer = objectOf(output)
  const items = outer?.content
  const single = Array.isArray(items) && items.length === 1 ? objectOf(items[0]) : undefined

  return (
    objectOf(outer?.structuredContent) ??
    (single?.type === 'text' ? objectOf(single.text) : undefined) ??
    outer
  )
}
