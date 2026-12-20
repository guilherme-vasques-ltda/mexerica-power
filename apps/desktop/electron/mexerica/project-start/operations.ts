// Local folder operations for starting and publishing a project repository (MEP-1383).
import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'
import { GithubGitError } from '../github-git/network.ts'

import { listLocalRepos, publishLocal, startFromScratch } from './start.ts'

import type { FolderOperation } from '../../../shared/mexerica/project-folders.ts'
import type { SignedIn } from '../../account-request.ts'

type LocalStartOperation = Extract<
  FolderOperation,
  { kind: 'startFromScratch' | 'localRepos' | 'publishLocal' }
>

type Deps = {
  projectId: (value: unknown) => string
  localFolder: (
    teamId: string,
    op: { folder: unknown; projectId?: unknown },
  ) => Promise<string | null>
  look: (
    teamId: string,
    op: { projectId: unknown; folder: unknown; repos: unknown },
  ) => Promise<unknown>
  account: () => Promise<SignedIn>
}

export type LocalStartResponse =
  | { ok: true; value: unknown }
  | { ok: false; status: number; message: string; code?: string; files?: string[] }

const moved = () => ({
  ok: false as const,
  status: FOLDER_MOVED,
  message: 'The project folder moved on this computer',
})

export async function runLocalStart(
  teamId: string,
  op: LocalStartOperation,
  deps: Deps,
): Promise<LocalStartResponse> {
  try {
    const projectId = deps.projectId(op.projectId)
    const root = await deps.localFolder(teamId, { projectId, folder: op.folder })

    if (root === null) return moved()
    const repos = Array.isArray(op.repos) ? op.repos : []
    const account = await deps.account()

    if (op.kind === 'localRepos') return { ok: true, value: await listLocalRepos(root) }
    if (op.kind === 'startFromScratch') {
      const value = await startFromScratch(
        teamId,
        {
          name: op.name,
          repoName: op.repoName,
          ...(op.github ? { github: op.github } : {}),
        },
        { account, root },
      )
      const listed = value.fullName ? [...repos, value.fullName] : repos

      await deps.look(teamId, { projectId, folder: op.folder, repos: listed })

      return { ok: true, value }
    }
    const value = await publishLocal(
      teamId,
      { name: op.name, owner: op.owner, isPublic: op.isPublic },
      { account, root },
    )

    await deps.look(teamId, { projectId, folder: op.folder, repos: [...repos, value.fullName] })

    return { ok: true, value }
  } catch (error) {
    if (error instanceof GithubGitError)
      return {
        ok: false,
        status: 400,
        message: error.message,
        code: error.kind,
        ...(error.files ? { files: error.files } : {}),
      }

    return {
      ok: false,
      status: 400,
      message: error instanceof Error ? error.message : 'Invalid repository',
    }
  }
}
