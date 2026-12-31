import { isObject } from './context-budget-content'
import { exhaustedDetail } from './lookup-progress'
import { lookupLimit, outsideLookupLimit } from './lookup-limit'

type Chat = Record<string, unknown>
const prefix = 'mcp__nuphos-tools__'

function named(tool: unknown) {
  if (!isObject(tool) || tool.type !== 'function' || !isObject(tool.function)) return
  const fn = tool.function

  return typeof fn.name === 'string' ? fn.name : undefined
}

// Do not advertise a read that would already be denied. Never override a
// forced tool or change the handler-side permission and scope checks.
export function allowedReads(payload: Chat) {
  const { messages, tools, tool_choice: choice } = payload

  if (!Array.isArray(messages) || !Array.isArray(tools) || !tools.length) return payload
  if (choice !== undefined && choice !== 'auto') return payload
  const user: unknown = messages.findLast((m) => isObject(m) && m.role === 'user')

  if (!isObject(user) || typeof user.content !== 'string' || user.content.length > 4096)
    return payload
  const limit = lookupLimit(user.content)

  if (!limit && messages.length < 7) return payload
  // Bare client names are meaningful only on a recognized Mexerica tool surface.
  const native = tools.some((t) => {
    if (
      named(t) !== 'memory_get' ||
      !isObject(t) ||
      !isObject(t.function) ||
      !isObject(t.function.parameters)
    )
      return false
    const fields = t.function.parameters.properties

    return isObject(fields) && 'memoryId' in fields && 'scope' in fields && 'query' in fields
  })
  const keep = !limit
    ? tools
    : tools.filter((tool) => {
        const full = named(tool)

        if (!full || (!native && !full.startsWith(prefix))) return true
        const name = full.startsWith(prefix) ? full.slice(prefix.length) : full

        return !outsideLookupLimit(limit, name, limit)
      })

  // Re-evaluate evidence only for a native read-only menu. A forced tool,
  // mixed vendor surface or mutation must retain its original semantics.
  let next = keep

  if (keep.length && !limit && (native || keep.every((t) => named(t)?.startsWith(prefix)))) {
    const namespace = native ? '' : prefix
    const readOnly = keep.every((t) => {
      const n = named(t)

      return n && n.startsWith(namespace) && outsideLookupLimit('none', n.slice(namespace.length))
    })

    // Suppress only the stalled search. Notes or another document can still
    // supply the missing attribute, even after repeated personal hits.
    const stop = readOnly && exhaustedDetail(messages, user.content, namespace)

    if (stop === 'complete') next = []
    else if (stop === 'personal')
      next = keep.filter((tool) => named(tool) !== namespace + 'memory_get')
  }
  if (next.length === tools.length) return payload
  if (next.length) return { ...payload, tools: next }
  const { tools: _tools, tool_choice: _choice, parallel_tool_calls: _parallel, ...plain } = payload

  return plain
}
