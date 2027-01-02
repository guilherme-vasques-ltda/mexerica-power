import type { EntityRef } from '../../api/entity-ref-types.ts'
import type { Part } from '../../components/agent/panel/parts.ts'

const statuses = new Set(['pending', 'in_progress', 'requires_user_auth', 'done'])

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object') return value as Record<string, unknown>
}

export function todoToolRefs(part: Part): EntityRef[] {
  if (
    part.type !== 'tool' ||
    part.state !== 'output-available' ||
    !/^(?:mcp__nuphos-tools__)?todos$/.test(part.toolName)
  )
    return []
  const output = record(part.output)

  if (
    Array.isArray(output?.todos) &&
    !output.todos.some((row: unknown) => record(row)?.status === 'requires_user_auth')
  )
    return []
  const rows = Array.isArray(output?.todos) ? output.todos : [output?.updated]
  const ids = new Set<string>()

  for (const row of rows.slice(0, 100)) {
    const item = record(row)

    if (
      typeof item?.id === 'string' &&
      /^[\da-f]{24}$/i.test(item.id) &&
      typeof item.status === 'string' &&
      statuses.has(item.status)
    )
      ids.add(item.id)
  }

  return [...ids].map((id) => ({ kind: 'todo', id }))
}
