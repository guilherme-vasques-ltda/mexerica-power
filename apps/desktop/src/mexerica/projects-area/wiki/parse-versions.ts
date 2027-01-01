// Versions, undo answers and a block answer of a project Wiki.
import { number, optStr, parseWikiAnswer, parseWikiBlock, record, str } from './parse.ts'

import type {
  WikiBlockAnswer,
  WikiChange,
  WikiChangeKind,
  WikiPart,
  WikiUndoAnswer,
  WikiVersionSummary,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'

const KINDS = new Set<WikiChangeKind>(['added', 'changed', 'removed'])

function change(value: unknown): WikiChange | null {
  if (
    !record(value) ||
    !str(value.id) ||
    !str(value.page) ||
    !str(value.title) ||
    !KINDS.has(value.kind as WikiChangeKind)
  )
    return null
  if (value.before !== undefined && value.before !== null && !str(value.before)) return null
  if (value.after !== undefined && value.after !== null && !str(value.after)) return null

  return {
    id: value.id,
    page: value.page,
    title: value.title,
    kind: value.kind as WikiChangeKind,
    ...(optStr(value.heading) ? { heading: value.heading as string } : {}),
    ...(optStr(value.reason) ? { reason: value.reason as string } : {}),
    ...(value.before !== undefined ? { before: value.before } : {}),
    ...(value.after !== undefined ? { after: value.after } : {}),
  }
}

function versionSummary(value: unknown): WikiVersionSummary | null {
  if (
    !record(value) ||
    !number(value.revision) ||
    !str(value.author) ||
    !str(value.at) ||
    typeof value.canUndo !== 'boolean' ||
    !Array.isArray(value.changes)
  )
    return null
  const changes = value.changes.map(change)

  if (changes.some((item) => item === null)) return null

  return {
    revision: value.revision,
    author: value.author,
    at: value.at,
    ...(value.created === true ? { created: true as const } : {}),
    ...(number(value.undoOf) ? { undoOf: value.undoOf } : {}),
    canUndo: value.canUndo,
    changes: changes as WikiChange[],
  }
}

export function parseWikiVersions(value: unknown): WikiVersions | null {
  if (!record(value) || !number(value.revision) || !Array.isArray(value.items)) return null
  const items = value.items.map(versionSummary)

  if (items.some((item) => item === null)) return null

  return { revision: value.revision, items: items as WikiVersionSummary[] }
}

export function parseWikiVersion(value: unknown): WikiVersionSummary | null {
  return versionSummary(value)
}

function part(value: unknown): WikiPart | null {
  if (
    !record(value) ||
    !str(value.page) ||
    !str(value.title) ||
    !KINDS.has(value.kind as WikiChangeKind)
  )
    return null

  return {
    page: value.page,
    title: value.title,
    kind: value.kind as WikiChangeKind,
    ...(optStr(value.heading) ? { heading: value.heading as string } : {}),
  }
}

export function parseWikiUndo(value: unknown): WikiUndoAnswer | null {
  const page = parseWikiAnswer(value)

  if (!page || !record(value) || !record(value.undo)) return null
  const undo = value.undo
  const undone = Array.isArray(undo.undone) ? undo.undone.map(part) : null
  const notUndone = Array.isArray(undo.notUndone) ? undo.notUndone.map(part) : null

  if (
    !number(undo.revision) ||
    !undone ||
    undone.some((item) => item === null) ||
    !notUndone ||
    notUndone.some((item) => item === null)
  )
    return null

  return {
    ...page,
    undo: {
      revision: undo.revision,
      undone: undone as WikiPart[],
      notUndone: notUndone as WikiPart[],
    },
  }
}

export function parseWikiBlockAnswer(value: unknown): WikiBlockAnswer | null {
  if (!record(value) || !number(value.revision)) return null
  const block = parseWikiBlock(value.block)

  return block ? { revision: value.revision, block } : null
}
