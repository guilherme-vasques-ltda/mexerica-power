// Shared pieces for starting a project repository and publishing local folders (MEP-1383).
// Tokens go only through networkGit's environment, never in argv or on disk.
import { lstat, mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { gitMarker } from '../../project-memory/sources-git.ts'
import { inspectGit, repository } from '../../project-workspaces/git.ts'
import { isInside } from '../../project-workspaces/paths.ts'
import { githubToken, resolveGithubInstallation } from '../github-git/account.ts'
import { GithubGitError, localGit, localGitPaths, networkGit } from '../github-git/network.ts'
import { blockedSecretPaths } from '../github-git/secrets.ts'
import { tooBroad } from '../project-folders-core.ts'
import { commitIdentity, needsSignoff } from '../worktree-publish/commit-identity.ts'

import { isStartRepoName } from '../../../shared/mexerica/project-start.ts'

import type { LocalRepo, StartResult } from '../../../shared/mexerica/project-start.ts'
import type { SignedIn } from '../../account-request.ts'
import type { GithubInstallation, GithubToken } from '../github-git/account.ts'
import type { NetworkGitOptions } from '../github-git/network.ts'

export type StartGithub = { owner: string; isPublic: boolean }
export type StartInput = {
  name: string
  repoName: string
  github?: StartGithub
}
export type PublishInput = { name: string; owner: string; isPublic: boolean }
export type PublishResult = { fullName: string; branch: string }
export type StartContext = {
  account: SignedIn
  root: string
  allowProtocol?: string
  remoteUrl?: (owner: string, repo: string) => string
  fetch?: typeof fetch
  signal?: AbortSignal
  timeoutMs?: number
  github?: {
    installation?: (
      account: SignedIn,
      teamId: string,
      owner: string,
    ) => Promise<GithubInstallation | null>
    token?: (account: SignedIn, teamId: string, installationId: number) => Promise<GithubToken>
  }
  git?: (root: string, args: string[], options: NetworkGitOptions) => Promise<string>
}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const OPERATIONS = [
  'rebase-merge',
  'rebase-apply',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'BISECT_LOG',
]

export function checkedRoot(root: string) {
  if (!root || !path.isAbsolute(root)) throw new Error('Invalid project directory')
  const resolved = path.resolve(root)

  if (tooBroad(resolved)) throw new Error('Choose a folder for this project only')

  return resolved
}

export function checkedName(value: unknown) {
  if (!isStartRepoName(value)) throw new Error('Invalid repository name')

  return value
}

export function checkedOwner(value: unknown) {
  if (typeof value !== 'string' || !OWNER.test(value)) throw new Error('Invalid repository owner')

  return value
}

export function startError(error: unknown): StartResult['error'] {
  if (error instanceof GithubGitError) {
    if (
      error.kind === 'auth' ||
      error.kind === 'exists' ||
      error.kind === 'network' ||
      error.kind === 'cancelled'
    )
      return { kind: error.kind }
  }

  return { kind: 'unknown' }
}

export async function githubAccess(ctx: StartContext, teamId: string, owner: string) {
  const installation = await (ctx.github?.installation ?? resolveGithubInstallation)(
    ctx.account,
    teamId,
    owner,
  )

  if (!installation) throw new GithubGitError('auth', 'GitHub connection is unavailable')
  const auth = await (ctx.github?.token ?? githubToken)(
    ctx.account,
    teamId,
    installation.installationId,
  )

  if (!auth.token) throw new GithubGitError('auth', 'GitHub authentication is unavailable')

  return { installation, auth }
}

export async function writeInitialFiles(dest: string, name: string, repoName: string) {
  const title = name.replace(/[\r\n]+/g, ' ').trim() || repoName

  await writeFile(path.join(dest, 'README.md'), `# ${title}\n`)
  await writeFile(path.join(dest, '.gitignore'), '.env\n.env.*\n!.env.example\n')
}

export async function commitInitial(
  dest: string,
  coAuthor: () => Promise<GithubToken['commitCoAuthor']>,
  signal?: AbortSignal,
) {
  const identity = await commitIdentity(dest, coAuthor)
  const signoff = await needsSignoff(dest)
  const args = ['commit', '--no-verify', ...(signoff ? ['--signoff'] : []), '-m', 'Initial commit']

  await localGit(dest, args, { signal, env: identity })
}

export async function addOrigin(dest: string, url: string, signal?: AbortSignal) {
  await localGit(dest, ['remote', 'add', 'origin', url], { signal })
}

export async function pushBranch(
  ctx: StartContext,
  dest: string,
  branch: string,
  token: string,
  signal?: AbortSignal,
) {
  const git = ctx.git ?? networkGit

  await git(dest, ['push', '--porcelain', '--no-verify', 'origin', `HEAD:refs/heads/${branch}`], {
    token,
    signal,
    timeoutMs: ctx.timeoutMs ?? 120_000,
    ...(ctx.allowProtocol ? { allowProtocol: ctx.allowProtocol } : {}),
  })
}

export async function prepareDestination(root: string, name: string) {
  const dest = path.join(root, name)

  if (dest === root || !isInside(root, dest) || path.dirname(dest) !== root)
    throw new Error('Invalid repository name')
  await mkdir(root, { recursive: true })
  const existing = await lstat(dest).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })

  if (existing) {
    if (!existing.isDirectory() || (await readdir(dest)).length > 0)
      throw new Error('Repository folder is not empty')

    return dest
  }
  await mkdir(dest)

  return dest
}

export async function preparePublishFolder(root: string, name: string) {
  const dest = path.join(root, name)

  if (dest === root || !isInside(root, dest) || path.dirname(dest) !== root)
    throw new Error('Invalid repository name')
  const stat = await lstat(dest).catch(() => null)

  if (!stat?.isDirectory()) throw new Error('Repository folder is unavailable')
  const marker = await gitMarker(dest)

  if (!marker?.isDirectory() && !marker?.isFile())
    throw new Error('This folder is not a Git repository')
  await repository(dest)

  return dest
}

export async function hasOperation(dest: string) {
  const gitDir = (await inspectGit(dest, 'rev-parse', '--path-format=absolute', '--git-dir')).trim()

  for (const name of OPERATIONS) {
    const found = await lstat(path.join(gitDir, name)).catch(() => null)

    if (found) return true
  }

  return false
}

export async function checkSecrets(dest: string) {
  const tracked = await localGitPaths(dest, ['ls-files', '-z'])
  // -c lists what a merge itself adds; plain log prints nothing for a merge.
  const history = await localGitPaths(dest, ['log', '-c', '-z', '--name-only', '--format=', 'HEAD'])
  const blocked = [...new Set(blockedSecretPaths([...tracked, ...history]))]

  if (blocked.length)
    throw new GithubGitError('secret-files', 'Some files look like secrets', blocked)
}

export type { LocalRepo }
