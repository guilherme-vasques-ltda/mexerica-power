// Folders of a project on each computer (MEP-1314). The path is this computer's alone: main picks
// it in a native dialog, keeps it in its own file and checks it is still the same folder. The
// server only hears, per computer, an opaque reference, its name and whether each folder is ready.
import type { IssuesOperation } from './project-issues/request.ts'
import type { ProjectHttpRequest, ProjectOperation } from '../../src/mexerica/projects/contract.ts'
import type { TalkOperation } from './project-talk.ts'
import type { ProjectWritesOperation } from './project-writes.ts'
import type { ProjectFilesOperation } from './project-files.ts'
import type { FoundOperation } from './project-found.ts'
import type { VaultOperation } from './project-vault.ts'
import type { WikiOperation } from './project-wiki.ts'

export type FolderState = 'default' | 'chosen' | 'moved'
export type RepoFolderState = 'ready' | 'missing'
/** Why a picked folder was not linked to a repository. */
export type LinkRefusal = 'other_repository' | 'too_broad'
export type RepoFolder = {
  fullName: string
  state: RepoFolderState
  /** This computer only: the folder the person picked for it, what the project's folder calls it, and whether it is gone. */
  linked?: { path: string; name: string; moved: boolean }
}

/** One of the person's computers, as the server keeps it: never a path. */
export type ComputerFolders = {
  device: string
  label: string
  folder: FolderState
  repos: RepoFolder[]
  updatedAt: string
}

/** This computer: the same, plus where the project is here. */
export type ThisComputer = Omit<ComputerFolders, 'updatedAt'> & { path: string | null }

/** What a local operation needs to judge the folders: the project's default folder and repos. */
type Local = { projectId: string; folder: string; repos: string[] }

export type FolderOperation =
  | ProjectFilesOperation
  | FoundOperation
  | { kind: 'folders'; projectId: string }
  | { kind: 'forgetComputer'; projectId: string; device: string }
  | ({ kind: 'thisComputer' } & Local)
  | ({ kind: 'chooseFolder' } & Local)
  | ({ kind: 'defaultFolder' } & Local)
  /** Where a task here works: the chosen folder, or the default one. Refused while it moved. */
  | { kind: 'localFolder'; folder: string; projectId?: string }
  /** Clones one repository of the project into its folder here, in the background. */
  | { kind: 'cloneRepo'; projectId: string; fullName: string }
  /** Points a repository to the folder the person already has here, or stops doing so. */
  | { kind: 'locateRepo' | 'unlinkRepo'; projectId: string; fullName: string }
  /** The background clones of the project on this computer. */
  | { kind: 'clones'; projectId: string }
  /** Stops a clone that is still running. */
  | { kind: 'cancelClone'; projectId: string; fullName: string }
  /** Starts a new project folder here, optionally publishing it to GitHub. */
  | {
      kind: 'startFromScratch'
      projectId: string
      repoName: string
      github?: { owner: string; isPublic: boolean }
    }
  /** Git folders inside the project folder here that are not on GitHub yet. */
  | { kind: 'localRepos'; projectId: string }
  /** Publishes one local Git folder as a new GitHub repository. */
  | {
      kind: 'publishLocal'
      projectId: string
      name: string
      owner: string
      isPublic: boolean
    }

/** Everything the renderer may ask main about projects. */
export type AnyProjectOperation =
  | ProjectOperation
  | FolderOperation
  | IssuesOperation
  | VaultOperation
  | WikiOperation
  | TalkOperation
  | ProjectWritesOperation

const LOCAL_FOLDER_KINDS = new Set([
  'thisComputer',
  'chooseFolder',
  'defaultFolder',
  'localFolder',
  'locateRepo',
  'unlinkRepo',
  'findFolders',
  'useFound',
  'declineFound',
  'cloneRepo',
  'clones',
  'cancelClone',
  'startFromScratch',
  'localRepos',
  'publishLocal',
  'searchFiles',
  'revealFile',
])

const FOLDER_KINDS = new Set(['folders', 'forgetComputer', ...LOCAL_FOLDER_KINDS])

export const isFolderOperation = (
  op: { kind?: unknown } | null | undefined,
): op is FolderOperation => typeof op?.kind === 'string' && FOLDER_KINDS.has(op.kind)

/** Status main answers when a project's chosen folder is no longer the one picked. */
export const FOLDER_MOVED = 409

const UUID = /^[a-f0-9-]{36}$/u

export const DEVICE_REF = /^[a-f0-9]{32}$/u

function checked(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid id')

  return value
}

/** The server route of a folder operation that has one; local ones never become a route. */
export function folderRequest(teamId: string, op: FolderOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !/^[\w.:-]{1,128}$/u.test(teamId)) throw new Error('Invalid id')
  const base = `/teams/${encodeURIComponent(teamId)}/mexerica-projects`

  if (op.kind === 'folders')
    return { method: 'GET', path: `${base}/${checked(op.projectId, UUID)}/folders` }
  if (op.kind === 'forgetComputer')
    return {
      method: 'DELETE',
      path: `${base}/${checked(op.projectId, UUID)}/folders/${checked(op.device, DEVICE_REF)}`,
    }
  throw new Error('Invalid project request')
}

const FOLDER_STATES = new Set(['default', 'chosen', 'moved'])

function parseRepos(value: unknown): RepoFolder[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const repo = item as Partial<RepoFolder> | null

    return repo &&
      typeof repo.fullName === 'string' &&
      (repo.state === 'ready' || repo.state === 'missing')
      ? [
          {
            fullName: repo.fullName,
            state: repo.state,
            ...(typeof repo.linked?.path === 'string' && typeof repo.linked.name === 'string'
              ? {
                  linked: {
                    path: repo.linked.path,
                    name: repo.linked.name,
                    moved: repo.linked.moved,
                  },
                }
              : {}),
          },
        ]
      : []
  })
}

/** The person's computers as the server sent them; anything malformed is dropped. */
export function parseComputers(value: unknown): ComputerFolders[] {
  const list = (value as { computers?: unknown } | null)?.computers

  return (Array.isArray(list) ? list : []).flatMap((item: unknown) => {
    const c = item as Partial<ComputerFolders> | null

    return c &&
      typeof c.device === 'string' &&
      DEVICE_REF.test(c.device) &&
      typeof c.label === 'string' &&
      typeof c.folder === 'string' &&
      FOLDER_STATES.has(c.folder) &&
      typeof c.updatedAt === 'string'
      ? [
          {
            device: c.device,
            label: c.label,
            folder: c.folder,
            repos: parseRepos(c.repos),
            updatedAt: c.updatedAt,
          },
        ]
      : []
  })
}

/** This computer as main answered it. */
export function parseThisComputer(value: unknown): ThisComputer | null {
  const c = value as Partial<ThisComputer> | null

  if (
    !c ||
    typeof c.device !== 'string' ||
    typeof c.label !== 'string' ||
    typeof c.folder !== 'string' ||
    !FOLDER_STATES.has(c.folder)
  )
    return null

  return {
    device: c.device,
    label: c.label,
    folder: c.folder,
    path: typeof c.path === 'string' ? c.path : null,
    repos: parseRepos(c.repos),
  }
}
