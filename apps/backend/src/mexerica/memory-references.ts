import { isObject } from './context-budget-content'

type Json = Readonly<Record<string, unknown>>
type Step = { index: number; name: string; message: Json }[]
const NATIVE = new Set(['memory_get', 'mcp__nuphos-tools__memory_get'])

function searchResult(content: unknown) {
  if (typeof content !== 'string' || content.length > 128 * 1024) return
  try {
    const data: unknown = JSON.parse(content)

    // Only compact, unmodified MCP search replies. Never change errors, id reads or summaries.
    if (!isObject(data) || data.ok !== true || data.kind !== 'search' || data.error) return
    if (!Array.isArray(data.results) || data.results.length > 20) return
    if (JSON.stringify(data) !== content) return

    return { data, rows: data.results as unknown[] }
  } catch {
    return
  }
}

function identity(row: Json) {
  const { memoryId, updatedAt, text, scope, matchedBy: _method, ...other } = row

  if (typeof memoryId !== 'string' || !memoryId || typeof text !== 'string' || !text) return
  if (scope !== 'personal' && scope !== 'team') return
  if (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) return
  if (row.stale || row.validUntil || row.expiresAt || row.reference) return

  return JSON.stringify([memoryId, updatedAt, text, scope, other])
}

/**
 * Project only the current outbound window. No cache or retained authorization. The first copy
 * must be in the preceding completed search step. Parallel calls never depend on each other.
 * Re-evaluate from the unmodified transcript on every send, including retries and compaction.
 */
export function memoryReferences(messages: unknown[], steps: Step[]) {
  // Rebuild every turn from left to right so appending a user message cannot
  // restore a duplicate body in an earlier prefix. Gaps reset the preceding step.
  const start = messages.findIndex((m) => isObject(m) && m.role === 'user')

  if (start < 0 || steps.length < 2) return
  let previous = new Set<string>()
  let end = start
  let speaker: unknown
  let edited: unknown[] | undefined
  let changed = 0
  let gain = 0

  for (const step of steps) {
    const first = step[0]!.index

    if (first <= start) continue
    const assistant = messages[first - 1]

    // Break the chain at any intervening message, incomplete call or opaque content.
    if (
      first !== end + 2 ||
      !isObject(assistant) ||
      Array.isArray(assistant.content) ||
      assistant.name !== speaker
    )
      previous.clear()
    speaker = isObject(assistant) ? assistant.name : undefined
    end = first + step.length - 1
    const current = new Set<string>()

    for (const { name, message, index } of step) {
      if (!NATIVE.has(name) || message.isError || message.error) continue
      const contentBefore = messages[index]

      if (contentBefore !== message) continue
      const search = searchResult(message.content)

      if (!search) continue
      let repeated = false
      const results = search.rows.map((row) => {
        if (!isObject(row)) return row
        const key = identity(row)

        if (!key) return row
        current.add(key)
        if (!previous.has(key)) return row
        repeated = true
        const { memoryId, scope, updatedAt, matchedBy } = row

        return {
          memoryId,
          scope,
          updatedAt,
          matchedBy,
          reference: 'Already shown. Stop if answered or detail absent.',
        }
      })

      if (!repeated) continue
      const content = JSON.stringify({ ...search.data, results })
      const saved =
        Buffer.byteLength(JSON.stringify(message.content)) -
        Buffer.byteLength(JSON.stringify(content))

      if (saved <= 0 || content.length >= String(message.content).length) continue
      edited ??= messages.slice()
      edited[index] = { ...message, content }
      gain += saved
      changed++
    }
    previous = current
  }

  return edited && { edited, gain, changed }
}
