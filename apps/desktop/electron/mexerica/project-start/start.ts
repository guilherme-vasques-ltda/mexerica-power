// Starts a project repository here and publishes it to GitHub when asked (MEP-1383).
import { createRepository } from '../github-git/github-api.ts'
import { GithubGitError, localGit } from '../github-git/network.ts'
import { githubHttpsUrl } from '../github-git/remote.ts'

import {
  addOrigin,
  checkedName,
  checkedOwner,
  checkedRoot,
  commitInitial,
  githubAccess,
  prepareDestination,
  pushBranch,
  startError,
  writeInitialFiles,
} from './common.ts'
import { listLocalRepos, publishLocal } from './publish.ts'

import type { StartResult } from '../../../shared/mexerica/project-start.ts'
import type { StartContext, StartInput } from './common.ts'

export { listLocalRepos, publishLocal }
export type {
  PublishInput,
  PublishResult,
  StartContext,
  StartGithub,
  StartInput,
} from './common.ts'

export async function startFromScratch(
  teamId: string,
  input: StartInput,
  ctx: StartContext,
): Promise<StartResult> {
  const root = checkedRoot(ctx.root)
  const repoName = checkedName(input.repoName)
  const github = input.github

  if (github) checkedOwner(github.owner)
  const dest = await prepareDestination(root, repoName)
  const signal = ctx.signal
  let authPromise: ReturnType<typeof githubAccess> | undefined
  let authError: unknown
  const githubAuth = async () => {
    if (!github) throw new GithubGitError('auth', 'GitHub connection is unavailable')
    authPromise ??= githubAccess(ctx, teamId, github.owner)

    return await authPromise
  }

  await localGit(dest, ['init', '-b', 'main'], { signal })
  await writeInitialFiles(dest, input.name, repoName)
  await localGit(dest, ['add', '--', 'README.md', '.gitignore'], { signal })
  await commitInitial(
    dest,
    async () => {
      if (!github) return null
      try {
        return (await githubAuth()).auth.commitCoAuthor
      } catch (error) {
        authError ??= error

        return null
      }
    },
    signal,
  )

  if (!github) return { fullName: null, branch: 'main' }

  let originAdded = false

  try {
    if (authError) {
      throw authError instanceof Error
        ? authError
        : new GithubGitError('unknown', 'GitHub request failed')
    }
    const { installation, auth } = await githubAuth()
    const created = await createRepository({
      owner: github.owner,
      repo: repoName,
      private: !github.isPublic,
      accountType: installation.accountType ?? 'User',
      token: auth.token,
      signal,
      fetchImpl: ctx.fetch,
    })

    if (created.fullName !== `${github.owner}/${repoName}`)
      throw new GithubGitError('unknown', 'GitHub answer was invalid')
    const url = ctx.remoteUrl?.(github.owner, repoName) ?? githubHttpsUrl(github.owner, repoName)

    await addOrigin(dest, url, signal)
    originAdded = true
    await pushBranch(ctx, dest, 'main', auth.token, signal)

    return { fullName: created.fullName, branch: 'main' }
  } catch (error) {
    if (originAdded)
      await localGit(dest, ['remote', 'remove', 'origin'], { signal }).catch(() => {})
    if (signal?.aborted) return { fullName: null, branch: 'main', error: { kind: 'cancelled' } }

    return { fullName: null, branch: 'main', error: startError(error) }
  }
}
