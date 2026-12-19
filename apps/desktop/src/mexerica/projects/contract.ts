/* eslint-disable max-lines -- DeliverablesOperation joins the project operations here */
// Projects (MEP-500), mounted by the server at /teams/:teamId/mexerica-projects: GitHub
// repositories, one branch each, with instructions and who sees them. The renderer names an
// operation; only main turns it into a path (`projectRequest`), so no free path crosses IPC.
import type { RoutedElsewhere } from './area-contract.ts'
import type { DeliverablesOperation } from '../projects-area/deliverables/contract.ts'

export type ProjectVisibility = 'team' | 'private' | 'members'

export type ProjectRepo = { fullName: string; branch: string }

export type ServerProject = {
  id: string
  name: string
  /** Under the home folder of the computer a task runs on, e.g. `Mexerica/loja`. */
  folder: string
  repos: ProjectRepo[]
  instructions: string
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
>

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
  | { kind: 'localFolder'; folder: string }
  | DeliverablesOperation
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
  { ok: true; value: unknown } | { ok: false; status: number; message: string }

export type ProjectHttpRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
}

export const PROJECT_LIMITS = { name: 80, repos: 20, instructions: 8_000, members: 100 } as const

const SEGMENT = /^[\w.:-]{1,128}$/u
const PROJECT_ID = /^[a-f0-9-]{36}$/u
const MEMBER = /^[A-Za-z0-9_-]{1,64}$/u
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/u

export const PROJECT_FOLDER = /^Mexerica\/[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** The branch names the server accepts: what git takes and a shell cannot misread. */
export function isBranchName(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 200 &&
    /^[A-Za-z0-9._/-]+$/u.test(value) &&
    !value.startsWith('-') &&
    !value.startsWith('/') &&
    !value.endsWith('/') &&
    !value.endsWith('.') &&
    !value.endsWith('.lock') &&
    !value.includes('..') &&
    !value.includes('//')
  )
}

export const isRepoName = (value: string) => REPO.test(value)

function checkedDraft(value: unknown): ProjectDraft {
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

    return { fullName: repo.fullName, branch: repo.branch }
  })
  const memberIds = draft.memberIds.map((id: unknown) => {
    if (typeof id !== 'string' || !MEMBER.test(id)) throw new Error('Invalid project')

    return id
  })

  return {
    name: draft.name.trim(),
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
        body: { expectedRevision, ...checkedDraft(unchecked.project) },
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
    case 'deliverables':
    case 'deliverable':
    case 'createDeliverable':
    case 'updateDeliverable':
    case 'removeDeliverable':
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

  return {
    id: p.id,
    name: p.name,
    folder: p.folder,
    repos: p.repos.filter(
      (repo): repo is ProjectRepo =>
        typeof repo?.fullName === 'string' && typeof repo.branch === 'string',
    ),
    instructions: typeof p.instructions === 'string' ? p.instructions : '',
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
