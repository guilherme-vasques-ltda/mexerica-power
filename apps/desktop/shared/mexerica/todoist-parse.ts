// Reads what the server sent about Todoist. A shape the app does not know is refused whole; a
// reason from a newer server becomes a general one, so the rest still shows.
import { oneOf, record, strings, text, textOrNull } from './json-shape.ts'
import { TODOIST_EFFECTS, TODOIST_FIELDS, TODOIST_HELD, TODOIST_PROBLEMS } from './todoist.ts'

import type {
  TodoistAccount,
  TodoistConflict,
  TodoistCopies,
  TodoistHeld,
  TodoistLink,
  TodoistPreview,
  TodoistProject,
  TodoistState,
} from './todoist.ts'

const count = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
const yesNo = (value: unknown): value is boolean => typeof value === 'boolean'

/** Every row parsed, or null when one is not understood. */
function every<T>(value: unknown, parse: (row: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null
  const rows = value.map(parse)

  return rows.every((row) => row !== null) ? rows : null
}

const parseNamed = (value: unknown) => {
  const row = record(value)

  return row && text(row.id) && text(row.name) ? { id: row.id, name: row.name } : null
}

export function parseTodoistAccount(value: unknown): TodoistAccount | null {
  const row = record(value)
  const projectIds = strings(row?.projectIds)
  const bots = every(row?.bots, (each) => {
    const grant = record(each)
    const effects = every(grant?.effects, (effect) =>
      oneOf(effect, TODOIST_EFFECTS) ? effect : null,
    )

    return grant && text(grant.botId) && effects ? { botId: grant.botId, effects } : null
  })

  if (
    !row ||
    !text(row.email) ||
    !text(row.name) ||
    !oneOf(row.status, ['active', 'reconnect'] as const) ||
    !yesNo(row.readOnly) ||
    !yesNo(row.allProjects) ||
    !projectIds ||
    !bots
  ) {
    return null
  }

  return {
    email: row.email,
    name: row.name,
    status: row.status,
    readOnly: row.readOnly,
    ...(text(row.accountKey) && { accountKey: row.accountKey }),
    ...(text(row.accessRevision) && { accessRevision: row.accessRevision }),
    ...(yesNo(row.canDelete) && { canDelete: row.canDelete }),
    bots,
    ...(yesNo(row.newBots) ? { newBots: row.newBots } : {}),
    allProjects: row.allProjects,
    projectIds,
  }
}

function parseHeld(value: unknown): TodoistHeld | null {
  const row = record(value)

  return row && text(row.title) && oneOf(row.side, ['mexerica', 'todoist'] as const)
    ? {
        side: row.side,
        title: row.title,
        reason: oneOf(row.reason, TODOIST_HELD) ? row.reason : 'other',
      }
    : null
}

function parseConflict(value: unknown): TodoistConflict | null {
  const row = record(value)

  return row &&
    text(row.pairId) &&
    text(row.title) &&
    oneOf(row.field, TODOIST_FIELDS) &&
    text(row.mexerica) &&
    text(row.todoist) &&
    text(row.token)
    ? {
        pairId: row.pairId,
        title: row.title,
        field: row.field,
        mexerica: row.mexerica,
        todoist: row.todoist,
        token: row.token,
      }
    : null
}

export function parseTodoistLink(value: unknown): TodoistLink | null {
  const row = record(value)
  const project = parseNamed(row?.project)
  const held = every(row?.held, parseHeld)
  const conflicts = every(row?.conflicts, parseConflict)
  const ended = record(row?.ended)

  if (
    !row ||
    !project ||
    !text(row.listId) ||
    !oneOf(row.state, ['active', 'paused'] as const) ||
    !textOrNull(row.problem) ||
    !yesNo(row.running) ||
    !count(row.linked) ||
    !held ||
    !ended ||
    !conflicts ||
    !textOrNull(row.syncedAt)
  ) {
    return null
  }

  return {
    project,
    listId: row.listId,
    state: row.state,
    problem:
      row.problem === null ? null : oneOf(row.problem, TODOIST_PROBLEMS) ? row.problem : 'failed',
    running: row.running,
    linked: row.linked,
    held,
    ended: Object.values(ended)
      .filter(count)
      .reduce((sum, n) => sum + n, 0),
    conflicts,
    syncedAt: row.syncedAt,
  }
}

export function parseTodoistState(value: unknown): TodoistState | null {
  const row = record(value)
  const sync = record(row?.sync)
  const lists = every(sync?.lists, parseNamed)

  if (row?.version !== 1 || !yesNo(row.available) || !sync || !yesNo(sync.available) || !lists)
    return null
  const bots = row.bots === null ? null : parseTodoistAccount(row.bots)
  const account = sync.account === null ? null : parseTodoistAccount(sync.account)
  const link = sync.link === null ? null : parseTodoistLink(sync.link)

  if (
    (row.bots !== null && !bots) ||
    (sync.account !== null && !account) ||
    (sync.link !== null && !link)
  )
    return null

  return {
    available: row.available,
    ...(row.draftAccess === true ? { draftAccess: true as const } : {}),
    ...(row.openTasks === true ? { openTasks: true as const } : {}),
    ...(row.botAccess === true ? { botAccess: true as const } : {}),
    bots,
    sync: { available: sync.available, account, lists, link },
  }
}

export const parseTodoistProjects = (value: unknown): TodoistProject[] | null =>
  every(record(value)?.projects, (each) => {
    const row = record(each)
    const named = parseNamed(row)

    return row && named
      ? {
          ...named,
          ...(text(row.parentId) && { parentId: row.parentId }),
          shared: row.shared === true,
          inbox: row.inbox === true,
        }
      : null
  })

const parseCopies = (value: unknown): TodoistCopies | null => {
  const row = record(value)
  const titles = strings(row?.titles)

  return row && count(row.count) && titles ? { count: row.count, titles } : null
}

export function parseTodoistPreview(value: unknown): TodoistPreview | null {
  const row = record(value)
  const project = parseNamed(row?.project)
  const toMexerica = parseCopies(row?.toMexerica)
  const toTodoist = parseCopies(row?.toTodoist)
  const held = every(row?.held, parseHeld)

  if (
    !row ||
    !project ||
    !text(row.listId) ||
    !toMexerica ||
    !toTodoist ||
    !count(row.joined) ||
    !count(row.differing) ||
    !held ||
    !yesNo(row.fits) ||
    !text(row.token)
  ) {
    return null
  }

  return {
    project,
    listId: row.listId,
    toMexerica,
    toTodoist,
    joined: row.joined,
    differing: row.differing,
    held,
    fits: row.fits,
    token: row.token,
  }
}
