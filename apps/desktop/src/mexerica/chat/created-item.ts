// What a personal area tool created or updated, read from its result (MEP-983, MEPO-487): the chat
// shows one line with what was saved, a way to open it and, when the server sent what it needs, to
// undo it. Never the raw result.
export type SaveUndo = { id: string; rev: number; fields?: Record<string, unknown> }
export type CreatedItem = {
  area: 'tasks' | 'people' | 'notes'
  title: string
  updated?: boolean
  due?: { date: string; time?: string }
  open?: string
  undo?: SaveUndo
}

const TOOL = /(?:^|__|: )personal_(?:task|person|note)_(?:create|update)$/u
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu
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

/** Undo for a person's own notes and contacts; a task is undone in My tasks. */
function undoOf(value: unknown, area: string, updated: boolean): SaveUndo | undefined {
  const undo = objectOf(value)

  if (area === 'tasks' || typeof undo?.id !== 'string' || !UUID.test(undo.id)) return
  if (typeof undo.rev !== 'number' || !Number.isSafeInteger(undo.rev) || undo.rev < 1) return
  const fields = objectOf(undo.fields)

  if (updated && !fields) return

  return { id: undo.id, rev: undo.rev, ...(updated && fields ? { fields } : {}) }
}

export function readCreatedItem(toolName: string, output: unknown): CreatedItem | null {
  if (!TOOL.test(toolName)) return null
  const payload = payloadOf(output)
  const updated = toolName.endsWith('_update')
  const created = objectOf(updated ? payload?.updated : payload?.created)
  const area = created?.area
  const title = created?.title

  if (typeof area !== 'string' || !AREAS.has(area)) return null
  if (typeof title !== 'string' || !title.trim() || title.length > 300) return null
  const due = dueOf(created?.due)
  const open =
    typeof created?.open === 'string' && PAGE.test(created.open) ? created.open : undefined

  const undo = undoOf(created?.undo, area, updated)

  return {
    area: area as CreatedItem['area'],
    title: title.trim(),
    ...(updated ? { updated } : {}),
    ...(due ? { due } : {}),
    ...(open ? { open } : {}),
    ...(open && undo ? { undo } : {}),
  }
}
