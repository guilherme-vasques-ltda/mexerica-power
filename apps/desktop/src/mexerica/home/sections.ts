/**
 * A person's Sessions on Bots (MEP-413): named groups of Bots, kept per person and per team on
 * the server. A Bot is in one Session at most; a Bot in none is under "My Bots". The order of
 * `sessionIds` is the order on screen. `sessionIds` only ever filters the list the app already
 * received: an id that list does not have is never fetched nor opened, only left as it was.
 */
export type BotSection = {
  id: string
  name: string
  collapsed: boolean
  sessionIds: string[]
}

export type BotSectionsSnapshot = {
  sections: BotSection[]
  revision: number
  updatedAt: string | null
}

export const EMPTY_SNAPSHOT: BotSectionsSnapshot = { sections: [], revision: 0, updatedAt: null }

export const MAX_SECTION_NAME = 40
export const MAX_SECTIONS = 50
export const MAX_SESSION_ID = 64

/** One change a person makes: shown at once, sent with its revision, replayed once over a 409. */
export type BotSectionsEdit =
  | { kind: 'create'; id: string; name: string; sessionIds: string[] }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'delete'; id: string }
  | { kind: 'setCollapsed'; id: string; collapsed: boolean }
  /** The Sessions in the order given; one it does not name keeps its place after them. */
  | { kind: 'order'; ids: string[] }
  /** Into a Session (at `index`, or at the end), or out of every Session when `sectionId` is null. */
  | { kind: 'move'; sessionId: string; sectionId: string | null; index?: number }

const validSessionId = (id: string) => id.length > 0 && id.length <= MAX_SESSION_ID

function remove(sections: BotSection[], sessionId: string) {
  return sections.map((section) => {
    const at = section.sessionIds.indexOf(sessionId)

    if (at < 0) return section

    return { ...section, sessionIds: section.sessionIds.filter((id) => id !== sessionId) }
  })
}

function applyCreate(sections: BotSection[], edit: Extract<BotSectionsEdit, { kind: 'create' }>) {
  if (sections.some((section) => section.id === edit.id)) return sections
  const unique = [...new Set(edit.sessionIds.filter(validSessionId))]
  const moved = new Set(unique)

  return [
    ...sections.map((section) => ({
      ...section,
      sessionIds: section.sessionIds.filter((id) => !moved.has(id)),
    })),
    { id: edit.id, name: edit.name, collapsed: false, sessionIds: unique },
  ]
}

function applyOrder(sections: BotSection[], ids: string[]) {
  const at = (section: BotSection) => (ids.indexOf(section.id) + 1 || ids.length + 1) - 1

  return [...sections].sort((a, b) => at(a) - at(b))
}

function applyMove(sections: BotSection[], edit: Extract<BotSectionsEdit, { kind: 'move' }>) {
  const { sessionId, sectionId } = edit

  if (!validSessionId(sessionId)) return sections
  if (sectionId !== null && !sections.some((section) => section.id === sectionId)) return sections
  const from = sections.find((section) => section.sessionIds.includes(sessionId))
  const without = remove(sections, sessionId)

  if (sectionId === null) return without

  return without.map((section) => {
    if (section.id !== sectionId) return section
    // An index counts the list as it was, with the Bot still in it.
    const was = from?.id === sectionId ? from.sessionIds.indexOf(sessionId) : -1
    let target = edit.index ?? section.sessionIds.length

    if (was >= 0 && target > was) target -= 1
    const at = Math.min(Math.max(0, target), section.sessionIds.length)

    return {
      ...section,
      sessionIds: [...section.sessionIds.slice(0, at), sessionId, ...section.sessionIds.slice(at)],
    }
  })
}

/**
 * The list after the change. A change naming a Session that is gone changes nothing, so one
 * replayed over another device's list never brings a deleted Session back.
 */
export function applyEdit(sections: BotSection[], edit: BotSectionsEdit): BotSection[] {
  switch (edit.kind) {
    case 'create':
      return applyCreate(sections, edit)
    case 'rename':
      return sections.map((section) =>
        section.id === edit.id ? { ...section, name: edit.name } : section,
      )
    case 'delete':
      return sections.filter((section) => section.id !== edit.id)
    case 'setCollapsed':
      return sections.map((section) =>
        section.id === edit.id ? { ...section, collapsed: edit.collapsed } : section,
      )
    case 'order':
      return applyOrder(sections, edit.ids)
    case 'move':
      return applyMove(sections, edit)
  }
}

export type NameProblem = 'empty' | 'duplicate' | 'tooLong'

/** Two names that read the same to a person are the same name, as the server compares them. */
export const nameKey = (name: string) => name.normalize('NFKC').trim().toLowerCase()

/** Why `name` cannot be saved, or null when it can. `excluding` is the Session being renamed. */
export function nameProblem(
  name: string,
  sections: readonly BotSection[],
  excluding?: string,
): NameProblem | null {
  const trimmed = name.trim()

  if (!trimmed) return 'empty'
  if (trimmed.length > MAX_SECTION_NAME) return 'tooLong'
  const key = nameKey(trimmed)

  return sections.some((section) => section.id !== excluding && nameKey(section.name) === key)
    ? 'duplicate'
    : null
}

/** A new Session id the server accepts (`[A-Za-z0-9_-]{1,64}`). */
export const newSectionId = () => `s${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`

export const sectionOf = (sessionId: string, sections: readonly BotSection[]) =>
  sections.find((section) => section.sessionIds.includes(sessionId))

type Keyed = { key: string; parentKey?: string }

const SESSION_PREFIX = 'agent-session:'

/** The conversation id a Bots row stands for, or null for a row that is no conversation. */
export const rowSessionId = (item: Keyed) =>
  item.key.startsWith(SESSION_PREFIX) ? item.key.slice(SESSION_PREFIX.length) : null

export type BotGroups<T> = {
  groups: { section: BotSection; items: T[]; count: number }[]
  loose: { items: T[]; count: number }
}

/**
 * The Bots rows as the page shows them: each Session with the Bots it holds, in its order, then
 * the Bots in none. A row under another (a thread a Bot opened) follows the row above it. An id a
 * Session holds that is not among the rows (archived, pinned, gone) is left out of the group.
 */
export function groupBots<T extends Keyed>(
  items: readonly T[],
  sections: readonly BotSection[],
): BotGroups<T> {
  const keys = new Set(items.map((item) => item.key))
  const byKey = new Map(items.map((item) => [item.key, item]))
  const rootOf = (item: T): T => {
    const seen = new Set<string>()
    let row = item

    for (;;) {
      seen.add(row.key)
      const parent = row.parentKey && keys.has(row.parentKey) ? byKey.get(row.parentKey) : undefined

      if (!parent || seen.has(parent.key)) return row
      row = parent
    }
  }
  const families = new Map<string, T[]>()
  const order: string[] = []

  for (const item of items) {
    const root = rootOf(item).key
    const family = families.get(root)

    if (family) family.push(item)
    else {
      families.set(root, [item])
      order.push(root)
    }
  }
  const placed = new Set<string>()
  const groups = sections.map((section) => {
    const members: T[] = []
    let count = 0

    for (const sessionId of section.sessionIds) {
      const key = SESSION_PREFIX + sessionId
      const family = families.get(key)

      if (!family || placed.has(key)) continue
      placed.add(key)
      members.push(...family)
      count += 1
    }

    return { section, items: members, count }
  })
  const rest = order.filter((key) => !placed.has(key))

  return {
    groups,
    loose: { items: rest.flatMap((key) => families.get(key) ?? []), count: rest.length },
  }
}

/** The conversations the rows stand for that sit at the top of the list, not under another row. */
export function rootSessionIds(items: readonly Keyed[]): Set<string> {
  const keys = new Set(items.map((item) => item.key))

  return new Set(
    items.flatMap((item) => {
      const id = rowSessionId(item)

      return id && !(item.parentKey && keys.has(item.parentKey)) ? [id] : []
    }),
  )
}
