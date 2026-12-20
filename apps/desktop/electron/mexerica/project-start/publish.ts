// Publishes one local Git folder as a new GitHub repository (MEP-1383).
import { readdir } from 'node:fs/promises'
import path from 'node:path'

import { gitMarker } from '../../project-memory/sources-git.ts'
import { inspectGit, repository, verifyGitConfig } from '../../project-workspaces/git.ts'
import { createRepository } from '../github-git/github-api.ts'
import { GithubGitError, localGit } from '../github-git/network.ts'
import { githubHttpsUrl, parseGithubRemote } from '../github-git/remote.ts'
import { assertPublishConfig } from '../github-git/safe-config.ts'
import { blockedSecretPaths } from '../github-git/secrets.ts'

import {
  addOrigin,
  checkSecrets,
  checkedName,
  checkedOwner,
  checkedRoot,
  commitInitial,
  githubAccess,
  hasOperation,
  preparePublishFolder,
  pushBranch,
} from './common.ts'

import type { LocalRepo } from '../../../shared/mexerica/project-start.ts'
import type { PublishInput, PublishResult, StartContext } from './common.ts'

export async function publishLocal(
  teamId: string,
  input: PublishInput,
  ctx: StartContext,
): Promise<PublishResult> {
  const root = checkedRoot(ctx.root)
  const name = checkedName(input.name)

  checkedOwner(input.owner)
  const dest = await preparePublishFolder(root, name)

  assertPublishConfig(await verifyGitConfig(dest))
  const origin = (
    await inspectGit(dest, 'config', '--get', 'remote.origin.url').catch(() => '')
  ).trim()

  if (origin) throw new GithubGitError('has-origin', 'This folder already sends to another place.')
  if (await hasOperation(dest))
    throw new GithubGitError('unavailable', 'Finish the Git operation first.')

  const signal = ctx.signal
  const status = (await inspectGit(dest, 'status', '--porcelain')).trim()

  if (status) {
    await localGit(dest, ['add', '-A', '--', '.'], { signal })
    const staged = (await localGit(dest, ['diff', '--cached', '--name-only', '-z'], { signal }))
      .split('\0')
      .filter(Boolean)
    const blocked = blockedSecretPaths(staged)

    if (blocked.length) {
      await localGit(dest, ['reset', '-q'], { signal })
      throw new GithubGitError('secret-files', 'Some files look like secrets', blocked)
    }
    await commitInitial(
      dest,
      async () => {
        try {
          return (await githubAccess(ctx, teamId, input.owner)).auth.commitCoAuthor
        } catch {
          return null
        }
      },
      signal,
    )
  }
  await checkSecrets(dest)
  const branch = (await inspectGit(dest, 'rev-parse', '--abbrev-ref', 'HEAD')).trim()

  if (!branch || branch === 'HEAD') throw new GithubGitError('rejected', 'Invalid branch name')
  await inspectGit(dest, 'check-ref-format', '--branch', branch).catch(() => {
    throw new GithubGitError('rejected', 'Invalid branch name')
  })
  const { installation, auth } = await githubAccess(ctx, teamId, input.owner)
  const created = await createRepository({
    owner: input.owner,
    repo: name,
    private: !input.isPublic,
    accountType: installation.accountType ?? 'User',
    token: auth.token,
    signal,
    fetchImpl: ctx.fetch,
  })

  if (created.fullName !== `${input.owner}/${name}`)
    throw new GithubGitError('unknown', 'GitHub answer was invalid')
  const url = ctx.remoteUrl?.(input.owner, name) ?? githubHttpsUrl(input.owner, name)

  await addOrigin(dest, url, signal)
  await pushBranch(ctx, dest, branch, auth.token, signal)

  return { fullName: created.fullName, branch }
}

export async function listLocalRepos(root: string): Promise<LocalRepo[]> {
  const resolved = checkedRoot(root)
  const entries = await readdir(resolved, { withFileTypes: true }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  })
  const repos: LocalRepo[] = []

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (repos.length >= 20) break
    if (!entry.isDirectory()) continue
    const dir = path.join(resolved, entry.name)
    const marker = await gitMarker(dir).catch(() => null)

    if (!marker?.isDirectory() && !marker?.isFile()) continue
    let info

    try {
      assertPublishConfig(await verifyGitConfig(dir))
      info = await repository(dir)
    } catch {
      continue
    }
    if (!info) continue
    const origin = (
      await inspectGit(dir, 'config', '--get', 'remote.origin.url').catch(() => '')
    ).trim()

    if (parseGithubRemote(origin)) continue
    repos.push({ name: entry.name, branch: info.branch })
  }

  return repos
}
