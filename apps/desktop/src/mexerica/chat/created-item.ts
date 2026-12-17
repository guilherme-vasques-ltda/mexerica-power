// What a personal area tool created, read from its result (MEP-983): the chat shows one line
// with what was saved and a way to open it, never the raw result.
export type CreatedItem = {
  area: 'tasks' | 'people' | 'notes'
  title: string
  due?: { date: string; time?: string }
  open?: string
}

const TOOL = /(?:^|__|: )personal_(?:task|person|note)_create$/u
const AREAS = new Set(['tasks', 'people', 'notes'])
const PAGE = /^\/teams\/[^/?#]+\/(?:personal-tasks|people|notes)$/u

function objectOf(value: unknown): Record<string, unknown> | undefined {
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

function dueOf(value: unknown): CreatedItem['due'] {
  const due = objectOf(value)

  if (typeof due?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(due.date)) return
  const time =
    typeof due.time === 'string' && /^\d{2}:\d{2}$/u.test(due.time) ? due.time : undefined

  return time ? { date: due.date, time } : { date: due.date }
}

/** The tool's own payload, whether it arrived structured, as its one text block or bare. */
function payloadOf(output: unknown): Record<string, unknown> | undefined {
  const outer = objectOf(output)
  const items = outer?.content
  const single = Array.isArray(items) && items.length === 1 ? objectOf(items[0]) : undefined

  return (
    objectOf(outer?.structuredContent) ??
    (single?.type === 'text' ? objectOf(single.text) : undefined) ??
    outer
  )
}

export function readCreatedItem(toolName: string, output: unknown): CreatedItem | null {
  if (!TOOL.test(toolName)) return null
  const created = objectOf(payloadOf(output)?.created)
  const area = created?.area
  const title = created?.title

  if (typeof area !== 'string' || !AREAS.has(area)) return null
  if (typeof title !== 'string' || !title.trim() || title.length > 300) return null
  const due = dueOf(created?.due)
  const open =
    typeof created?.open === 'string' && PAGE.test(created.open) ? created.open : undefined

  return {
    area: area as CreatedItem['area'],
    title: title.trim(),
    ...(due ? { due } : {}),
    ...(open ? { open } : {}),
  }
}
