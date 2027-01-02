// Project Wiki as a book (MEP-2771): pages, parts and versions. Shared by the renderer and
// main, which turns these operations into routes; the renderer's value is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

export type WikiSource =
  | { kind: 'repo'; repo: string; paths: string[] }
  | { kind: 'project' }
  | { kind: 'note'; id: string }
  | { kind: 'deliverable'; id: string }
  | { kind: 'work'; sessionId: string }

export type WikiPage = {
  id: string
  parent?: string
  title: string
  about: string
  depends: string[]
  related: string[]
  sources: WikiSource[]
  changedAt: string
}

export type WikiOutdated = {
  at: string
  reason?: string
  suggestion?: string
}

/** `by` is `'ai'` or the id of the person who wrote it (`''` for a deleted account). */
export type WikiBlock = {
  id: string
  page: string
  heading?: string
  text: string
  by: string
  sources: WikiSource[]
  outdated?: WikiOutdated
}

export type WikiAuto = {
  on: boolean
  perDay: number | null
  mine: boolean
  runtimeId?: string
  model?: string
}

export type WikiProgress = { done: number; total: number }

export type WikiErrorCode =
  | 'owner_unavailable'
  | 'runtime_missing'
  | 'runtime_unavailable'
  | 'runtime_unsupported'
  | 'repo_unavailable'
  | 'ai_failed'
  | 'outline_empty'
  | 'failed'

export type WikiWaiting = 'computer' | 'limit' | 'retry'

export type WikiChangeSummary = {
  page: string
  heading?: string
  reason?: string
  at: string
}

export type WikiAnswer = {
  revision: number
  state: 'idle' | 'running' | 'failed'
  error?: WikiErrorCode
  pending: boolean
  waiting?: WikiWaiting
  progress?: WikiProgress
  canEdit: boolean
  auto: WikiAuto
  usedToday: number
  pages: WikiPage[]
  blocks: WikiBlock[]
  closedRepos: string[]
  changes: WikiChangeSummary[]
  updatedAt?: string
}

export type WikiChangeKind = 'added' | 'changed' | 'removed'

export type WikiChange = {
  id: string
  page: string
  title: string
  heading?: string
  kind: WikiChangeKind
  reason?: string
  before?: string | null
  after?: string | null
}

export type WikiVersionSummary = {
  revision: number
  author: string
  at: string
  created?: true
  undoOf?: number
  canUndo: boolean
  changes: WikiChange[]
}

export type WikiVersions = {
  revision: number
  items: WikiVersionSummary[]
}

export type WikiPart = {
  page: string
  title: string
  heading?: string
  kind: WikiChangeKind
}

export type WikiUndoAnswer = WikiAnswer & {
  undo: { revision: number; undone: WikiPart[]; notUndone: WikiPart[] }
}

export type WikiBlockAnswer = { revision: number; block: WikiBlock }

export type WikiSettingsInput = {
  on?: boolean
  perDay?: number | null
  runtimeId?: string | null
  model?: string | null
}

export type WikiOperation =
  | { kind: 'wiki'; projectId: string }
  | { kind: 'saveWikiSettings'; projectId: string; settings: WikiSettingsInput }
  | { kind: 'refreshWiki'; projectId: string }
  | {
      kind: 'patchWikiBlock'
      projectId: string
      blockId: string
      expectedRevision: number
      text: string
    }
  | {
      kind: 'answerWikiSuggestion'
      projectId: string
      blockId: string
      expectedRevision: number
      suggestion: 'accept' | 'dismiss'
    }
  | { kind: 'wikiVersions'; projectId: string }
  | { kind: 'wikiVersion'; projectId: string; revision: number }
  | {
      kind: 'undoWikiVersion'
      projectId: string
      revision: number
      expectedRevision: number
    }

const WIKI_KINDS = new Set<string>([
  'wiki',
  'saveWikiSettings',
  'refreshWiki',
  'patchWikiBlock',
  'answerWikiSuggestion',
  'wikiVersions',
  'wikiVersion',
  'undoWikiVersion',
])

const SEGMENT = /^[\w.:-]{1,128}$/u
const PROJECT_ID = /^[a-f0-9-]{36}$/u
const BLOCK_ID = /^[\w.:-]{1,128}$/u
const REVISION = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export const isWikiOperation = (
  value: { kind?: unknown } | null | undefined,
): value is WikiOperation => typeof value?.kind === 'string' && WIKI_KINDS.has(value.kind)

const checked = (value: unknown, pattern: RegExp): string => {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid id')

  return value
}

const revision = (value: unknown, positive: boolean): number => {
  if (!REVISION(value) || (positive && value < 1)) throw new Error('Invalid revision')

  return value
}

function checkedSettings(value: unknown): WikiSettingsInput {
  const settings = value as Partial<WikiSettingsInput> | null

  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    throw new Error('Invalid settings')
  const out: WikiSettingsInput = {}

  if (settings.on !== undefined) {
    if (typeof settings.on !== 'boolean') throw new Error('Invalid settings')
    out.on = settings.on
  }
  if (settings.perDay !== undefined) {
    if (
      settings.perDay !== null &&
      (!Number.isSafeInteger(settings.perDay) || settings.perDay < 1 || settings.perDay > 24)
    )
      throw new Error('Invalid settings')
    out.perDay = settings.perDay
  }
  if (settings.runtimeId !== undefined) {
    if (settings.runtimeId !== null && !SEGMENT.test(settings.runtimeId))
      throw new Error('Invalid settings')
    out.runtimeId = settings.runtimeId
  }
  if (settings.model !== undefined) {
    if (
      settings.model !== null &&
      (typeof settings.model !== 'string' || settings.model.length > 200)
    )
      throw new Error('Invalid settings')
    out.model = settings.model
  }
  if (Object.keys(out).length === 0) throw new Error('Invalid settings')

  return out
}

/** The authenticated route for a Wiki operation. */
export function wikiRequest(teamId: string, op: WikiOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid id')
  const unchecked = op as WikiOperation | null | undefined

  if (!unchecked || typeof unchecked !== 'object') throw new Error('Invalid Wiki request')
  const base = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${checked(unchecked.projectId, PROJECT_ID)}/wiki`

  switch (unchecked.kind) {
    case 'wiki':
      return { method: 'GET', path: base }
    case 'saveWikiSettings':
      return {
        method: 'PUT',
        path: `${base}/settings`,
        body: checkedSettings(unchecked.settings),
      }
    case 'refreshWiki':
      return { method: 'POST', path: `${base}/refresh` }
    case 'patchWikiBlock': {
      if (typeof unchecked.text !== 'string') throw new Error('Invalid text')

      return {
        method: 'PATCH',
        path: `${base}/blocks/${checked(unchecked.blockId, BLOCK_ID)}`,
        body: {
          expectedRevision: revision(unchecked.expectedRevision, true),
          text: unchecked.text,
        },
      }
    }
    case 'answerWikiSuggestion': {
      if (unchecked.suggestion !== 'accept' && unchecked.suggestion !== 'dismiss')
        throw new Error('Invalid suggestion')

      return {
        method: 'PATCH',
        path: `${base}/blocks/${checked(unchecked.blockId, BLOCK_ID)}`,
        body: {
          expectedRevision: revision(unchecked.expectedRevision, true),
          suggestion: unchecked.suggestion,
        },
      }
    }
    case 'wikiVersions':
      return { method: 'GET', path: `${base}/versions` }
    case 'wikiVersion':
      return { method: 'GET', path: `${base}/versions/${revision(unchecked.revision, false)}` }
    case 'undoWikiVersion':
      return {
        method: 'POST',
        path: `${base}/versions/${revision(unchecked.revision, false)}/undo`,
        body: { expectedRevision: revision(unchecked.expectedRevision, true) },
      }
    default:
      throw new Error('Invalid Wiki request')
  }
}
