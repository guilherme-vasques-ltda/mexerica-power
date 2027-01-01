// What the server answers for a project Wiki. Unknown fields are ignored; a broken
// answer becomes null so the client can say in words that the Wiki could not be read.
import type {
  WikiAnswer,
  WikiAuto,
  WikiBlock,
  WikiChangeSummary,
  WikiErrorCode,
  WikiOutdated,
  WikiPage,
  WikiProgress,
  WikiSource,
  WikiWaiting,
} from '../../../../shared/mexerica/project-wiki.ts'

export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const str = (value: unknown): value is string => typeof value === 'string'
export const optStr = (value: unknown): string | undefined => (str(value) ? value : undefined)
export const number = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
export const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every(str) ? value : null

function source(value: unknown): WikiSource | null {
  if (!record(value)) return null
  if (value.kind === 'repo') {
    const paths = strings(value.paths)

    return paths && str(value.repo) ? { kind: 'repo', repo: value.repo, paths } : null
  }
  if (value.kind === 'project') return { kind: 'project' }
  if (value.kind === 'note' && str(value.id)) return { kind: 'note', id: value.id }
  if (value.kind === 'deliverable' && str(value.id)) return { kind: 'deliverable', id: value.id }
  if (value.kind === 'work' && str(value.sessionId))
    return { kind: 'work', sessionId: value.sessionId }

  return null
}

function sources(value: unknown): WikiSource[] | null {
  if (!Array.isArray(value)) return null
  const out: WikiSource[] = []

  for (const item of value) {
    const parsed = source(item)

    // A source kind this app does not know yet is dropped, not a broken answer.
    if (parsed) out.push(parsed)
  }

  return out
}

export function parseWikiPage(value: unknown): WikiPage | null {
  if (!record(value)) return null
  const depends = strings(value.depends)
  const related = strings(value.related)
  const list = sources(value.sources)

  if (
    !str(value.id) ||
    !value.id ||
    !str(value.title) ||
    !str(value.about) ||
    !str(value.changedAt) ||
    !depends ||
    !related ||
    !list
  )
    return null
  if (value.parent !== undefined && value.parent !== null && !str(value.parent)) return null

  return {
    id: value.id,
    ...(optStr(value.parent) ? { parent: value.parent! } : {}),
    title: value.title,
    about: value.about,
    depends,
    related,
    sources: list,
    changedAt: value.changedAt,
  }
}

function outdated(value: unknown): WikiOutdated | null | undefined {
  if (value === undefined || value === null) return undefined
  if (!record(value) || !str(value.at)) return null

  return {
    at: value.at,
    ...(optStr(value.reason) ? { reason: value.reason as string } : {}),
    ...(optStr(value.suggestion) ? { suggestion: value.suggestion as string } : {}),
  }
}

export function parseWikiBlock(value: unknown): WikiBlock | null {
  if (!record(value)) return null
  const list = sources(value.sources)
  const old = outdated(value.outdated)

  if (
    !str(value.id) ||
    !str(value.page) ||
    !str(value.text) ||
    !str(value.by) ||
    !list ||
    old === null
  )
    return null
  if (value.heading !== undefined && value.heading !== null && !str(value.heading)) return null

  return {
    id: value.id,
    page: value.page,
    ...(optStr(value.heading) ? { heading: value.heading! } : {}),
    text: value.text,
    by: value.by,
    sources: list,
    ...(old ? { outdated: old } : {}),
  }
}

const ERROR_CODES = new Set<WikiErrorCode>([
  'owner_unavailable',
  'runtime_missing',
  'runtime_unavailable',
  'runtime_unsupported',
  'repo_unavailable',
  'ai_failed',
  'outline_empty',
  'failed',
])
const WAITING = new Set<WikiWaiting>(['computer', 'limit', 'retry'])

function auto(value: unknown): WikiAuto | null {
  if (
    !record(value) ||
    typeof value.on !== 'boolean' ||
    typeof value.mine !== 'boolean' ||
    (value.perDay !== null && !number(value.perDay))
  )
    return null

  return {
    on: value.on,
    perDay: value.perDay,
    mine: value.mine,
    ...(optStr(value.runtimeId) ? { runtimeId: value.runtimeId as string } : {}),
    ...(optStr(value.model) ? { model: value.model as string } : {}),
  }
}

function progress(value: unknown): WikiProgress | null | undefined {
  if (value === undefined) return undefined

  return record(value) && number(value.done) && number(value.total)
    ? { done: value.done, total: value.total }
    : null
}

function changeSummary(value: unknown): WikiChangeSummary | null {
  if (!record(value) || !str(value.page) || !str(value.at)) return null

  return {
    page: value.page,
    at: value.at,
    ...(optStr(value.heading) ? { heading: value.heading as string } : {}),
    ...(optStr(value.reason) ? { reason: value.reason as string } : {}),
  }
}

export function parseWikiAnswer(value: unknown): WikiAnswer | null {
  if (!record(value)) return null
  const autoValue = auto(value.auto)
  const done = progress(value.progress)
  const closedRepos = strings(value.closedRepos)
  const pages = Array.isArray(value.pages) ? value.pages.map(parseWikiPage) : null
  const blocks = Array.isArray(value.blocks) ? value.blocks.map(parseWikiBlock) : null
  const changes = Array.isArray(value.changes) ? value.changes.map(changeSummary) : null
  const state = value.state

  if (
    !number(value.revision) ||
    (state !== 'idle' && state !== 'running' && state !== 'failed') ||
    typeof value.pending !== 'boolean' ||
    typeof value.canEdit !== 'boolean' ||
    !autoValue ||
    !number(value.usedToday) ||
    !pages ||
    pages.some((page) => page === null) ||
    !blocks ||
    blocks.some((block) => block === null) ||
    !closedRepos ||
    !changes ||
    changes.some((change) => change === null) ||
    done === null
  )
    return null
  if (value.error !== undefined && !ERROR_CODES.has(value.error as WikiErrorCode)) return null
  if (value.waiting !== undefined && !WAITING.has(value.waiting as WikiWaiting)) return null
  if (value.updatedAt !== undefined && !str(value.updatedAt)) return null

  return {
    revision: value.revision,
    state,
    ...(value.error ? { error: value.error as WikiErrorCode } : {}),
    pending: value.pending,
    ...(value.waiting ? { waiting: value.waiting as WikiWaiting } : {}),
    ...(done ? { progress: done } : {}),
    canEdit: value.canEdit,
    auto: autoValue,
    usedToday: value.usedToday,
    pages: pages as WikiPage[],
    blocks: blocks as WikiBlock[],
    closedRepos,
    changes: changes as WikiChangeSummary[],
    ...(value.updatedAt ? { updatedAt: value.updatedAt } : {}),
  }
}
