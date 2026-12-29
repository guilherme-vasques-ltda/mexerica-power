import { parseArea } from './area-contract.ts'
import { parseNotes, parseProject } from './contract.ts'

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

/**
 * Whether this team's server keeps projects. An old one answers 404 and reads as no, so the app
 * keeps its local folders only.
 */
export type ProjectCapabilities = {
  projects: boolean
  notes: boolean
  privateNotes: boolean
  decisions?: boolean
  decisionWrites?: boolean
  /** The Projects area with groups (MEP-620); off unless the server says so. */
  area: boolean
  /** The page that lists and manages every project (MEP-1293). */
  management: boolean
  /** Each computer's folders of a project, and their states (MEP-1314). */
  folders: boolean
  /** A repository can stay linked while Bots stop getting it. */
  reposForBots: boolean
  categories: boolean
  /** A project may point to a folder of the team's Drive (MEP-1608). */
  driveFolder: boolean
  /** Each project opens on its own Bot (MEP-1974). */
  bot: boolean
  /** A project keeps rules, in force or as drafts (MEP-1974). */
  rules: boolean
  ruleExpiry?: boolean
  ruleReceipt?: boolean
  /** Project deliverables (MEP-1296); the three below need this one too. */
  deliverables: boolean
  /** A cited deliverable is read with the citer's access (MEP-1308). */
  deliverableMentions: boolean
  deliverableComments: boolean
  /** Versions and a trash (MEP-1307). */
  deliverableHistory: boolean
  deliverableApprovals?: boolean
  /** Project workflows (MEP-1389). */
  workflows: boolean
}

export async function projectCapabilities(teamId: string): Promise<ProjectCapabilities> {
  try {
    const value = (await request(teamId, { kind: 'capabilities' })) as Record<
      string,
      unknown
    > | null

    const deliverables = value?.deliverables === 1

    return {
      projects: value?.projects === 1,
      notes: value?.projectNotes === 1,
      privateNotes: value?.sealedProjectNotes === 1,
      ...(value?.projectDecisions === 1 ? { decisions: true } : {}),
      ...(value?.projectDecisionWrites === 1 ? { decisionWrites: true } : {}),
      area: value?.projectsArea === 1,
      management: value?.projectManagement === 1,
      folders: value?.projectFolders === 1,
      reposForBots: value?.reposForBots === 1,
      categories: value?.projectCategories === 1,
      driveFolder: value?.projectDriveFolder === 1,
      bot: value?.projectBot === 1,
      rules: value?.projectRules === 1,
      ...(value?.projectRuleExpiry === 1 ? { ruleExpiry: true } : {}),
      ...(value?.projectRuleReceipt === 1 ? { ruleReceipt: true } : {}),
      deliverables,
      deliverableMentions: deliverables && value.deliverableMentions === 1,
      deliverableComments: deliverables && value.deliverableComments === 1,
      deliverableHistory: deliverables && value.deliverableHistory === 1,
      ...(deliverables && value.deliverableApprovals === 1 ? { deliverableApprovals: true } : {}),
      workflows: value?.projectWorkflows === 1,
    }
  } catch (error) {
    if (error instanceof ProjectError && error.status === 404)
      return {
        projects: false,
        notes: false,
        privateNotes: false,
        area: false,
        management: false,
        folders: false,
        reposForBots: false,
        categories: false,
        driveFolder: false,
        bot: false,
        rules: false,
        deliverables: false,
        deliverableMentions: false,
        deliverableComments: false,
        deliverableHistory: false,
        workflows: false,
      }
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

export async function addNote(teamId: string, projectId: string, note: NoteDraft) {
  await request(teamId, { kind: 'addNote', projectId, note })
}

export async function editNote(
  teamId: string,
  projectId: string,
  saved: ProjectNote,
  note: NoteDraft,
) {
  await request(teamId, {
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
  await request(teamId, {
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
