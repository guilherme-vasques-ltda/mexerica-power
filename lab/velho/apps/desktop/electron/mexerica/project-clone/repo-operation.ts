// Clones a repository of a project from its server record (MEP-1383): the renderer only names
// the project and repository; the repositories and default folder come from the server.
import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'
import { accountGone } from '../../account-request.ts'

import { repoFullName } from './clone.ts'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone.ts'
import type { SignedIn } from '../../account-request.ts'

export const CLONE_GENERIC_ERROR = 'Could not clone the repository'

export type CloneProject = { id: string; folder: string; repos: { fullName: string }[] }
type RepoCloneResponse =
  { ok: true; value: unknown } | { ok: false; status: number; message: string }

export type RepoCloneRequest = { projectId: unknown; fullName: unknown }

export type RepoCloneOperationDeps = {
  account: SignedIn
  listRoute: (teamId: string) => string
  parseProject: (value: unknown) => CloneProject | null
  fetchProjects: (route: string) => Promise<unknown>
  localFolder: (target: { projectId: string; folder: string }) => Promise<string | null>
  startClone: (
    input: { projectId: string; repos: string[]; fullName: string },
    ctx: { account: SignedIn; root: string; report: () => Promise<unknown> },
  ) => Promise<RepoCloneState>
  look: (target: { projectId: string; folder: string; repos: string[] }) => Promise<unknown>
}

const UUID = /^[a-f0-9-]{36}$/u

export async function runRepoClone(
  teamId: string,
  op: RepoCloneRequest,
  deps: RepoCloneOperationDeps,
): Promise<RepoCloneResponse> {
  try {
    if (typeof op.projectId !== 'string' || !UUID.test(op.projectId))
      throw new Error('Invalid project')
    const { fullName } = repoFullName(op.fullName)
    const answer = (await deps.fetchProjects(deps.listRoute(teamId))) as {
      projects?: unknown
    } | null
    const listed = Array.isArray(answer?.projects) ? answer.projects : []
    const project = listed
      .map((item) => deps.parseProject(item))
      .find((item) => item?.id === op.projectId)

    if (!project) throw new Error('Invalid project')
    const repos = project.repos.map((repo) => repo.fullName)

    if (!repos.includes(fullName)) throw new Error('Invalid repository')
    const root = await deps.localFolder({ projectId: project.id, folder: project.folder })

    if (root === null)
      return {
        ok: false,
        status: FOLDER_MOVED,
        message: 'The project folder moved on this computer',
      }
    const value = await deps.startClone(
      { projectId: project.id, repos, fullName },
      {
        account: deps.account,
        root,
        report: () => deps.look({ projectId: project.id, folder: project.folder, repos }),
      },
    )

    return { ok: true, value }
  } catch (error) {
    if (accountGone(error)) throw error

    return { ok: false, status: 400, message: CLONE_GENERIC_ERROR }
  }
}
