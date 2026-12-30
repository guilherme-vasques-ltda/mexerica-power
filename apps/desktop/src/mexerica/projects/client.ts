import { atlasError } from '../../api/errors.ts'

import { parseArea } from './area-contract.ts'
import { parseProjectCapabilities } from './capabilities.ts'
import { parseNotes, parseProject } from './contract.ts'

import type { ProjectCapabilities } from './capabilities.ts'
import type { NoteDraft, ProjectDraft, ProjectNote, ServerProject } from './contract.ts'
import type { AnyProjectOperation } from '../../../shared/mexerica/project-folders.ts'
import type { PrivateDevice, PrivateNote, PrivateNotes } from './private-contract.ts'

/** A refused request, with the HTTP status the server answered (0 when none). */
export class ProjectError extends Error {
  readonly status: number
  readonly code?: string
  readonly files?: string[]

  constructor(message: string, status: number, code?: string, files?: string[]) {
    super(message)
    this.name = 'ProjectError'
    this.status = status
    this.code = code
    this.files = files
  }
}

export async function request(teamId: string, op: AnyProjectOperation): Promise<unknown> {
  const response = await window.api.mexericaProjects(teamId, op)

  if (!response.ok)
    throw new ProjectError(response.message, response.status, response.code, response.files)

  return response.value
}

export function project(value: unknown): ServerProject {
  const parsed = parseProject(value)

  if (!parsed) throw new ProjectError('Unexpected project answer', 0)

  return parsed
}

export type { ProjectCapabilities } from './capabilities.ts'

export async function projectCapabilities(teamId: string): Promise<ProjectCapabilities> {
  try {
    return parseProjectCapabilities(await request(teamId, { kind: 'capabilities' }))
  } catch (error) {
    if (error instanceof ProjectError && error.status === 404) return parseProjectCapabilities(null)
    throw error
  }
}

export async function projectsSupported(teamId: string): Promise<boolean> {
  return (await projectCapabilities(teamId)).projects
}

export async function listNotes(
  teamId: string,
  projectId: string,
  state: 'active' | 'forgotten' = 'active',
): Promise<ProjectNote[]> {
  return parseNotes(await request(teamId, { kind: 'notes', projectId, state }))
}

/** The server answers `conflict`, in English, for a repeated text and for a note changed first. */
async function writeNote(teamId: string, op: AnyProjectOperation) {
  try {
    await request(teamId, op)
  } catch (error) {
    if (!(error instanceof ProjectError) || error.code !== 'conflict') throw error
    // Loaded only here: the logic tests run this file in Node, which cannot load the app's texts.
    const { t } = await import('../../i18n')
    const message =
      op.kind === 'addNote'
        ? t('This text was already saved or forgotten in this project. Change it to save it again.')
        : t(
            'This note changed, or this text is already in the project. Check the list and try again.',
          )
    const { code, status } = error

    throw new ProjectError(atlasError({ code, message }).message, status, code)
  }
}

export async function addNote(teamId: string, projectId: string, note: NoteDraft) {
  await writeNote(teamId, { kind: 'addNote', projectId, note })
}

export async function editNote(
  teamId: string,
  projectId: string,
  saved: ProjectNote,
  note: NoteDraft,
) {
  await writeNote(teamId, {
    kind: 'editNote',
    projectId,
    noteId: saved.id,
    version: saved.version,
    note,
  })
}

export async function dropNote(
  teamId: string,
  projectId: string,
  saved: ProjectNote,
  purge = false,
) {
  await writeNote(teamId, {
    kind: 'dropNote',
    projectId,
    noteId: saved.id,
    version: saved.version,
    purge,
  })
}

export const listPrivateNotes = async (teamId: string, projectId: string) =>
  (await request(teamId, { kind: 'privateNotes', projectId })) as PrivateNotes

export async function addPrivateNote(teamId: string, projectId: string, note: NoteDraft) {
  await request(teamId, { kind: 'addPrivate', projectId, note })
}

export async function editPrivateNote(
  teamId: string,
  projectId: string,
  saved: PrivateNote,
  note: NoteDraft,
) {
  await request(teamId, {
    kind: 'editPrivate',
    projectId,
    noteId: saved.id,
    version: saved.version,
    note,
  })
}

export async function dropPrivateNote(teamId: string, saved: PrivateNote) {
  await request(teamId, { kind: 'dropPrivate', noteId: saved.id })
}

export const listPrivateDevices = async (teamId: string) =>
  (await request(teamId, { kind: 'privateDevices' })) as PrivateDevice[]

export async function trustPrivateDevice(teamId: string, device: PrivateDevice) {
  await request(teamId, {
    kind: 'trustPrivate',
    deviceId: device.id,
    fingerprint: device.fingerprint,
  })
}

export async function startPrivateNotesOver(teamId: string) {
  await request(teamId, { kind: 'startPrivateOver' })
}

export async function confirmPrivateKey(teamId: string, code: string) {
  await request(teamId, { kind: 'confirmPrivateKey', code })
}

export async function listProjects(teamId: string): Promise<ServerProject[]> {
  const value = (await request(teamId, { kind: 'list' })) as { projects?: unknown } | null

  return (Array.isArray(value?.projects) ? value.projects : []).flatMap((item: unknown) => {
    const parsed = parseProject(item)

    return parsed ? [parsed] : []
  })
}

export const createProject = async (teamId: string, draft: ProjectDraft) =>
  project(await request(teamId, { kind: 'create', project: draft }))

export const updateProject = async (
  teamId: string,
  id: string,
  expectedRevision: number,
  draft: ProjectDraft,
) => project(await request(teamId, { kind: 'update', id, expectedRevision, project: draft }))

export async function removeProject(teamId: string, id: string): Promise<void> {
  await request(teamId, { kind: 'remove', id })
}

export async function moveBotToProject(
  teamId: string,
  sessionId: string,
  projectId: string | null,
): Promise<void> {
  await request(teamId, { kind: 'moveBot', sessionId, projectId })
}

/** The project's folder on this computer, where a task here works: the one chosen, or the default. */
export async function localProjectFolder(
  teamId: string,
  folder: string,
  projectId?: string,
): Promise<string> {
  const value = await request(teamId, { kind: 'localFolder', folder, projectId })

  if (typeof value !== 'string') throw new ProjectError('Unexpected folder', 0)

  return value
}

export const loadArea = async (teamId: string, projectId: string) =>
  parseArea(await request(teamId, { kind: 'area', projectId }))

/** Makes a group and answers its id, or undefined when the reply does not carry one. */
export async function createGroup(teamId: string, projectId: string, name: string) {
  const value = await request(teamId, { kind: 'createGroup', projectId, name })
  const id = (value as { id?: unknown } | null)?.id

  return typeof id === 'string' ? id : undefined
}

export async function renameGroup(
  teamId: string,
  projectId: string,
  groupId: string,
  name: string,
) {
  await request(teamId, { kind: 'renameGroup', projectId, groupId, name })
}

export async function deleteGroup(teamId: string, projectId: string, groupId: string) {
  await request(teamId, { kind: 'deleteGroup', projectId, groupId })
}

export async function placeTask(
  teamId: string,
  projectId: string,
  ref: string,
  groupId: string | null,
) {
  await request(teamId, { kind: 'placeTask', projectId, ref, groupId })
}
