// Local folder operations for starting and publishing a project repository (MEP-1383): the
// renderer only names the project; the folder, name and repositories come from the server.
import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'
import { GithubGitError } from '../github-git/network.ts'

import { listLocalRepos, publishLocal, startFromScratch } from './start.ts'

import type { FolderOperation } from '../../../shared/mexerica/project-folders.ts'
import type { SignedIn } from '../../account-request.ts'

export const LOCAL_GENERIC_ERROR = 'Could not use the project folder'

type LocalStartOperation = Extract<
  FolderOperation,
  { kind: 'startFromScratch' | 'localRepos' | 'publishLocal' }
>
export type LocalProject = {
  id: string
  name: string
  folder: string
  repos: { fullName: string }[]
}
type LocalStartResponse =
  | { ok: true; value: unknown }
  | { ok: false; status: number; message: string; code?: string; files?: string[] }

export type LocalStartDeps = {
  account: SignedIn
  listRoute: (teamId: string) => string
  parseProject: (value: unknown) => LocalProject | null
  fetchProjects: (route: string) => Promise<unknown>
  localFolder: (target: { projectId: string; folder: string }) => Promise<string | null>
  look: (target: { projectId: string; folder: string; repos: string[] }) => Promise<unknown>
}

const UUID = /^[a-f0-9-]{36}$/u

const moved = () => ({
  ok: false as const,
  status: FOLDER_MOVED,
  message: 'The project folder moved on this computer',
})

export async function runLocalStart(
  teamId: string,
  op: LocalStartOperation,
  deps: LocalStartDeps,
): Promise<LocalStartResponse> {
  try {
    if (typeof op.projectId !== 'string' || !UUID.test(op.projectId))
      throw new Error('Invalid project')
    const answer = (await deps.fetchProjects(deps.listRoute(teamId))) as {
      projects?: unknown
    } | null
    const listed = Array.isArray(answer?.projects) ? answer.projects : []
    const project = listed
      .map((item) => deps.parseProject(item))
      .find((item) => item?.id === op.projectId)

    if (!project) throw new Error('Invalid project')
    const root = await deps.localFolder({ projectId: project.id, folder: project.folder })

    if (root === null) return moved()
    const repos = project.repos.map((repo) => repo.fullName)

    if (op.kind === 'localRepos') return { ok: true, value: await listLocalRepos(root) }
    if (op.kind === 'startFromScratch') {
      const value = await startFromScratch(
        teamId,
        {
          name: project.name,
          repoName: op.repoName,
          ...(op.github ? { github: op.github } : {}),
        },
        { account: deps.account, root },
      )
      const listedRepos = value.fullName ? [...repos, value.fullName] : repos

      await deps.look({ projectId: project.id, folder: project.folder, repos: listedRepos })

      return { ok: true, value }
    }
    const value = await publishLocal(
      teamId,
      { name: op.name, owner: op.owner, isPublic: op.isPublic },
      { account: deps.account, root },
    )

    await deps.look({
      projectId: project.id,
      folder: project.folder,
      repos: [...repos, value.fullName],
    })

    return { ok: true, value }
  } catch (error) {
    if (error instanceof GithubGitError)
      return {
        ok: false,
        status: 400,
        message: LOCAL_GENERIC_ERROR,
        code: error.kind,
        ...(error.files ? { files: error.files } : {}),
      }

    return { ok: false, status: 400, message: LOCAL_GENERIC_ERROR }
  }
}
