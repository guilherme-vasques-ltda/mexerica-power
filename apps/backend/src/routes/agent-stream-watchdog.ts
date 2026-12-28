export function parseSseDataPayload(raw: string): Record<string, unknown> | null {
  const dataLines: string[] = []

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
  }
  if (dataLines.length === 0) return null
  const data = dataLines.join('\n')

  if (!data || data === '[DONE]') return null
  try {
    const parsed = JSON.parse(data)

    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
