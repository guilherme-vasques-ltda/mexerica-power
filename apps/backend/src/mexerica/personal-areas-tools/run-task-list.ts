import { config } from '@/config'

import { INBOX } from '../personal-tasks/model'

import { noteExcerpt, notePatterns } from './note-search'
import { DATA_NOTE, MAX_LISTED } from './run-shared'
import { secretIn } from './secrets'

import type { Run } from './run-shared'
import type { Item } from '../personal-tasks/model'

const FILTERED_LIMIT = 5
const specific = (query: string) =>
  /[\p{L}\p{N}]{3}/u.test(query) &&
  !/^(?:qual|como|que|quem|onde|quando|uma|para|por|com|meu|minha)\??$/iu.test(query)

function select(items: Item[], patterns: RegExp[], allowNotes: boolean) {
  const open = items.filter((item) => !item.completedAt && !item.archivedAt)
  const matches = (text: string) => patterns.every((pattern) => pattern.test(text))
  const titled = open.filter((item) => matches(item.title))

  if (titled.length || !allowNotes) return titled

  return open.filter((item) => item.notes && matches(item.notes))
}

// Partial text is deliberately separate from the editable notes field.
async function details(notes: string | undefined, patterns: RegExp[], allowNotes: boolean) {
  if (!notes) return {}
  if (!allowNotes) return { hasNotes: true }
  if (await secretIn([notes])) return { hasNotes: true, withheld: true }
  const excerpt = noteExcerpt(notes, patterns)

  return excerpt.clipped
    ? { hasNotes: true, notesExcerpt: excerpt.preview, clipped: true }
    : { notes }
}

export const listTasks: Run = async (owner, data, store) => {
  const { items, lists, blocks = [] } = await store.tasks.snapshot(owner)
  const listName = new Map(lists.map((list) => [list.id, list.name]))
  const query = (data.query as string | undefined)?.trim() ?? ''
  const patterns = notePatterns(query)
  const allowNotes = specific(query)
  const open = select(items, patterns, allowNotes).sort((a, b) =>
    (a.due?.date ?? '9999').localeCompare(b.due?.date ?? '9999'),
  )
  const limit = query ? FILTERED_LIMIT : MAX_LISTED
  const tasks = []
  let incomplete = false

  for (const item of open.slice(0, limit)) {
    const reserved = config.mexericaPersonalTasks.blocks
      ? blocks
          .filter((block) => block.taskId === item.id && block.status === 'open')
          .sort((a, b) => a.instant.localeCompare(b.instant))
          .map(({ date, time, zone, minutes }) => ({ date, time, timeZone: zone, minutes }))
      : []
    const { withheld, ...text } = await details(
      item.notes,
      patterns,
      allowNotes && open.length === 1,
    )

    if (withheld) incomplete = true
    tasks.push({
      id: item.id,
      title: item.title,
      priority: item.priority,
      ...(item.type ? { type: item.type } : {}),
      ...text,
      ...(item.due ? { due: item.due } : {}),
      ...(reserved.length ? { reserved } : {}),
      list: item.listId === INBOX ? 'Inbox' : (listName.get(item.listId) ?? ''),
    })
  }

  return {
    note: DATA_NOTE,
    tasks,
    more: open.length > limit,
    ...(incomplete ? { incomplete: true } : {}),
  }
}
