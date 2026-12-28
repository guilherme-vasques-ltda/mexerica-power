// Projects (MEP-500) at /teams/:teamId/mexerica-projects: repositories, branch, instructions, access.
// The renderer names an operation; only main builds the path (`projectRequest`), so none crosses IPC.
import { parseRules } from '../../../shared/mexerica/project-home.ts'
import { isRepoName } from '../../../shared/mexerica/repo-name.ts'

import { parseCategory } from './category-contract.ts'
import { driveFolderChange, driveFolderOf } from './drive-folder-contract.ts'
import { isBranchName, repoEntries, repoEntry } from './repo-entry.ts'

import type { ProjectRule } from '../../../shared/mexerica/project-home.ts'
import type { RoutedElsewhere } from './area-contract.ts'
import type { ProjectCategory } from './category-contract.ts'
import type { ProjectHttpRequest } from './http-request.ts'

export type ProjectVisibility = 'team' | 'private' | 'members'
export type ProjectRepo = { fullName: string; branch: string; useWithBots?: boolean }

export type ServerProject = {
  id: string
  name: string
  category?: ProjectCategory
  driveFolder?: string
  /** Under the home folder of the computer a task runs on, e.g. `Mexerica/loja`. */
  folder: string
  repos: ProjectRepo[]
  instructions: string
  /** Rules in force and drafts (MEP-1974); absent from a server that keeps none. */
  rules?: ProjectRule[]
  visibility: ProjectVisibility
  memberIds: string[]
  createdBy: string
  canEdit: boolean
  revision: number
  updatedAt?: string
}

export type ProjectDraft = Pick<
  ServerProject,
  'name' | 'repos' | 'instructions' | 'visibility' | 'memberIds'
> & { category?: ProjectCategory | null; driveFolder?: string | null }

export type ProjectOperation =
  | { kind: 'capabilities' }
  | { kind: 'list' }
  | { kind: 'create'; project: ProjectDraft }
  | { kind: 'update'; id: string; expectedRevision: number; project: ProjectDraft }
  | { kind: 'remove'; id: string }
  | { kind: 'moveBot'; sessionId: string; projectId: string | null }
  | { kind: 'notes'; projectId: string; state?: 'active' | 'forgotten' }
  | { kind: 'addNote'; projectId: string; note: NoteDraft }
  | { kind: 'editNote'; projectId: string; noteId: string; version: number; note: NoteDraft }
  | { kind: 'dropNote'; projectId: string; noteId: string; version: number; purge: boolean }
  /** Answered by main itself: where the project's folder is on this computer. */
  | { kind: 'localFolder'; folder: string; projectId?: string }
  | RoutedElsewhere

export type NoteKind = 'note' | 'decision'
export type NoteDraft = { kind: NoteKind; text: string }
/** A note or decision of the project (MEP-501), as the server sends it. */
export type ProjectNote = NoteDraft & {
  id: string
  version: number
  authorId: string
  updatedAt: string
  forgottenAt: string | null
  canManage: boolean
}
export const NOTE_LIMITS = { note: 800, decision: 500, perKind: 24 } as const

export type ProjectResponse =
  | { ok: true; value: unknown }
  | { ok: false; status: number; message: string; code?: string; files?: string[] }

export const PROJECT_LIMITS = { name: 80, repos: 20, instructions: 8_000, members: 100 } as const

const SEGMENT = /^[\w.:-]{1,128}$/u
const PROJECT_ID = /^[a-f0-9-]{36}$/u
const MEMBER = /^[A-Za-z0-9_-]{1,64}$/u

export const PROJECT_FOLDER = /^Mexerica\/[a-z0-9]+(?:-[a-z0-9]+)*$/u

export { isBranchName, isRepoName }
export type { ProjectHttpRequest }

function checkedDraft(value: unknown, updating = false): ProjectDraft {
  const draft = value as Partial<ProjectDraft> | null
  const visibility = draft?.visibility

  if (
    !draft ||
    typeof draft.name !== 'string' ||
    !draft.name.trim() ||
    draft.name.length > PROJECT_LIMITS.name ||
    typeof draft.instructions !== 'string' ||
    draft.instructions.length > PROJECT_LIMITS.instructions ||
    (visibility !== 'team' && visibility !== 'private' && visibility !== 'members') ||
    !Array.isArray(draft.repos) ||
    draft.repos.length > PROJECT_LIMITS.repos ||
    !Array.isArray(draft.memberIds) ||
    draft.memberIds.length > PROJECT_LIMITS.members
  )
    throw new Error('Invalid project')
  const repos = draft.repos.map((entry: unknown) => {
    const repo = entry as Partial<ProjectRepo> | null

    if (
      !repo ||
      typeof repo.fullName !== 'string' ||
      !isRepoName(repo.fullName) ||
      typeof repo.branch !== 'string' ||
      !isBranchName(repo.branch)
    )
      throw new Error('Invalid project')

    return repoEntry(repo as ProjectRepo)
  })
  const memberIds = draft.memberIds.map((id: unknown) => {
    if (typeof id !== 'string' || !MEMBER.test(id)) throw new Error('Invalid project')

    return id
  })

  const category = parseCategory(draft.category)

  if (draft.category != null && !category) throw new Error('Invalid project')
  const categoryChange = category ?? (updating ? draft.category : undefined)

  return {
    name: draft.name.trim(),
    ...(categoryChange !== undefined ? { category: categoryChange } : {}),
    ...driveFolderChange(draft.driveFolder, updating),
    repos,
    instructions: draft.instructions,
    visibility,
    memberIds: visibility === 'members' ? memberIds : [],
  }
}

function checkedNote(value: unknown): NoteDraft {
  const note = value as Partial<NoteDraft> | null
  const text = typeof note?.text === 'string' ? note.text.trim() : ''

  if (
    (note?.kind !== 'note' && note?.kind !== 'decision') ||
    !text ||
    text.length > NOTE_LIMITS[note.kind]
  )
    throw new Error('Invalid note')

  return { kind: note.kind, text }
}

function version(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error('Invalid version')

  return value as number
}

function projectId(value: unknown): string {
  if (typeof value !== 'string' || !PROJECT_ID.test(value)) throw new Error('Invalid id')

  return value
}

/** Main's only way from an operation to an authenticated route; anything else throws. */
export function projectRequest(teamId: string, op: ProjectOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid id')
  const base = `/teams/${encodeURIComponent(teamId)}/mexerica-projects`
  // The renderer's value crosses IPC: it is checked, not trusted to match the type.
  const unchecked = op as Exclude<ProjectOperation, RoutedElsewhere> | null | undefined

  switch (unchecked?.kind) {
    case 'capabilities':
      return { method: 'GET', path: `${base}/capabilities` }
    case 'list':
      return { method: 'GET', path: base }
    case 'create':
      return { method: 'POST', path: base, body: checkedDraft(unchecked.project) }
    case 'update': {
      const { expectedRevision } = unchecked

      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
        throw new Error('Invalid revision')

      return {
        method: 'PATCH',
        path: `${base}/${projectId(unchecked.id)}`,
        body: { expectedRevision, ...checkedDraft(unchecked.project, true) },
      }
    }
    case 'remove':
      return { method: 'DELETE', path: `${base}/${projectId(unchecked.id)}` }
    case 'moveBot': {
      const { sessionId } = unchecked

      if (typeof sessionId !== 'string' || !SEGMENT.test(sessionId)) throw new Error('Invalid id')

      return {
        method: 'PUT',
        path: `${base}/bots/${encodeURIComponent(sessionId)}`,
        body: { projectId: unchecked.projectId === null ? null : projectId(unchecked.projectId) },
      }
    }
    case 'notes': {
      const state = unchecked.state === 'forgotten' ? '?state=forgotten' : ''

      return { method: 'GET', path: `${base}/${projectId(unchecked.projectId)}/notes${state}` }
    }
    case 'addNote':
      return {
        method: 'POST',
        path: `${base}/${projectId(unchecked.projectId)}/notes`,
        body: checkedNote(unchecked.note),
      }
    case 'editNote':
      return {
        method: 'PATCH',
        path: `${base}/${projectId(unchecked.projectId)}/notes/${projectId(unchecked.noteId)}`,
        body: { version: version(unchecked.version), ...checkedNote(unchecked.note) },
      }
    case 'dropNote':
      return {
        method: 'DELETE',
        path: `${base}/${projectId(unchecked.projectId)}/notes/${projectId(unchecked.noteId)}?version=${String(version(unchecked.version))}${unchecked.purge ? '&purge=true' : ''}`,
      }
    case 'localFolder':
    case undefined:
      break
  }
  throw new Error('Invalid project request')
}

/** A project as the server sent it, or null for anything else. */
export function parseProject(value: unknown): ServerProject | null {
  const p = value as Partial<ServerProject> | null

  if (
    !p ||
    typeof p.id !== 'string' ||
    !PROJECT_ID.test(p.id) ||
    typeof p.name !== 'string' ||
    typeof p.folder !== 'string' ||
    !PROJECT_FOLDER.test(p.folder) ||
    !Array.isArray(p.repos) ||
    typeof p.revision !== 'number'
  )
    return null

  const category = parseCategory(p.category)

  return {
    id: p.id,
    name: p.name,
    ...(category ? { category } : {}),
    ...driveFolderOf(p.driveFolder),
    folder: p.folder,
    repos: repoEntries(p.repos),
    instructions: typeof p.instructions === 'string' ? p.instructions : '',
    ...(Array.isArray(p.rules) ? { rules: parseRules(p.rules) } : {}),
    visibility: p.visibility === 'private' || p.visibility === 'members' ? p.visibility : 'team',
    memberIds: Array.isArray(p.memberIds)
      ? p.memberIds.filter((id): id is string => typeof id === 'string')
      : [],
    createdBy: typeof p.createdBy === 'string' ? p.createdBy : '',
    canEdit: p.canEdit === true,
    revision: p.revision,
    ...(typeof p.updatedAt === 'string' ? { updatedAt: p.updatedAt } : {}),
  }
}

/** The notes a server sent, keeping only well-formed ones. */
export function parseNotes(value: unknown): ProjectNote[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const n = item as Partial<ProjectNote> | null

    if (
      !n ||
      typeof n.id !== 'string' ||
      (n.kind !== 'note' && n.kind !== 'decision') ||
      typeof n.text !== 'string' ||
      typeof n.version !== 'number'
    )
      return []

    return [
      {
        id: n.id,
        kind: n.kind,
        text: n.text,
        version: n.version,
        authorId: typeof n.authorId === 'string' ? n.authorId : '',
        updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : '',
        forgottenAt: typeof n.forgottenAt === 'string' ? n.forgottenAt : null,
        canManage: n.canManage === true,
      },
    ]
  })
}
