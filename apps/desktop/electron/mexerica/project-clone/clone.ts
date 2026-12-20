// Clones a project repository on this computer in the background (MEP-1383): in memory only,
// one entry per account, team, project and repository. The token goes only through the env of
// networkGit, never in argv or on disk.
import { lstat, mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { isInside } from '../../project-workspaces/paths.ts'
import { githubToken, resolveGithubInstallation } from '../github-git/account.ts'
import { GithubGitError, networkGit } from '../github-git/network.ts'
import { githubHttpsUrl, parseGithubRemote } from '../github-git/remote.ts'
import { tooBroad } from '../project-folders-core.ts'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone.ts'
import type { SignedIn } from '../../account-request.ts'
import type { GithubInstallation, GithubToken } from '../github-git/account.ts'
import type { NetworkGitOptions } from '../github-git/network.ts'

export type CloneInput = { projectId: unknown; repos: unknown; fullName: unknown }

export type CloneContext = {
  account: SignedIn
  root: string
  report?: () => Promise<unknown> | void
  allowProtocol?: string
  remoteUrl?: (owner: string, repo: string) => string
  github?: {
    installation?: (
      account: SignedIn,
      teamId: string,
      owner: string,
    ) => Promise<GithubInstallation | null>
    token?: (account: SignedIn, teamId: string, installationId: number) => Promise<GithubToken>
  }
  git?: (root: string, args: string[], options: NetworkGitOptions) => Promise<string>
  timeoutMs?: number
}

type Entry = {
  account: string
  teamId: string
  projectId: string
  fullName: string
  root: string
  state: 'cloning' | 'ready' | 'failed'
  kind?: RepoCloneState['kind']
  controller: AbortController
  done: Promise<void>
}

const clones = new Map<string, Entry>()
const PROJECT_ID = /^[a-f0-9-]{36}$/u
const CLONE_TIMEOUT_MS = 30 * 60_000
const WAIT_CAP_MS = 30 * 60_000

const accountKey = (account: SignedIn) => `${account.api}\0${account.userId}`

const keyOf = (account: SignedIn, teamId: string, projectId: string, fullName: string) =>
  [accountKey(account), teamId, projectId, fullName].join('\0')

function checkedProjectId(value: unknown): string {
  if (typeof value !== 'string' || !PROJECT_ID.test(value)) throw new Error('Invalid project')

  return value
}

function checkedFullName(
  fullName: unknown,
  repos: unknown,
): { fullName: string; owner: string; repo: string } {
  if (typeof fullName !== 'string') throw new Error('Invalid repository')
  const parsed = parseGithubRemote(`https://github.com/${fullName}`)

  if (!parsed || `${parsed.owner}/${parsed.repo}` !== fullName)
    throw new Error('Invalid repository')
  const list = Array.isArray(repos)
    ? repos.filter((item): item is string => typeof item === 'string')
    : []

  if (!list.includes(fullName)) throw new Error('Repository is not part of the project')

  return { fullName, ...parsed }
}

function publicState(entry: Entry): RepoCloneState {
  return {
    fullName: entry.fullName,
    state: entry.state,
    ...(entry.state === 'failed' && entry.kind ? { kind: entry.kind } : {}),
  }
}

const cloneKind = (error: unknown, aborted: boolean): RepoCloneState['kind'] => {
  if (aborted) return 'cancelled'
  if (error instanceof GithubGitError) {
    if (
      error.kind === 'auth' ||
      error.kind === 'network' ||
      error.kind === 'not-found' ||
      error.kind === 'cancelled'
    )
      return error.kind

    return 'unknown'
  }

  return 'unknown'
}

async function preflight(root: string, dest: string) {
  await mkdir(root, { recursive: true })
  const existing = await lstat(dest).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })

  if (!existing) return { created: true }
  if (!existing.isDirectory() || (await readdir(dest)).length > 0)
    throw new Error('Repository folder is not empty')

  return { created: false }
}

async function runClone(
  teamId: string,
  entry: Entry,
  ctx: CloneContext,
  dest: string,
  created: boolean,
  owner: string,
  repo: string,
) {
  let attempted = false

  try {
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
    const url = ctx.remoteUrl ? ctx.remoteUrl(owner, repo) : githubHttpsUrl(owner, repo)
    const git = ctx.git ?? networkGit

    attempted = true
    await git(entry.root, ['clone', '--no-recurse-submodules', '--', url, dest], {
      token: auth.token,
      signal: entry.controller.signal,
      timeoutMs: ctx.timeoutMs ?? CLONE_TIMEOUT_MS,
      ...(ctx.allowProtocol ? { allowProtocol: ctx.allowProtocol } : {}),
    })
    if (entry.controller.signal.aborted) throw new GithubGitError('cancelled', 'Cancelled')

    entry.state = 'ready'
    delete entry.kind
    try {
      await ctx.report?.()
    } catch {
      // The clone is here either way; the next look reports it again.
    }
  } catch (error) {
    entry.state = 'failed'
    entry.kind = cloneKind(error, entry.controller.signal.aborted)
    if (created && attempted && dest !== entry.root && isInside(entry.root, dest))
      await rm(dest, { recursive: true, force: true }).catch(() => {})
  }
}

/** Starts cloning one repository of the project in the background and answers its current state. */
export async function startClone(
  teamId: string,
  input: CloneInput,
  ctx: CloneContext,
): Promise<RepoCloneState> {
  const projectId = checkedProjectId(input.projectId)
  const { fullName, owner, repo } = checkedFullName(input.fullName, input.repos)

  if (!ctx.root || !path.isAbsolute(ctx.root)) throw new Error('Invalid project directory')
  const root = path.resolve(ctx.root)

  if (tooBroad(root)) throw new Error('Choose a folder for this project only')
  const dest = path.join(root, repo)

  if (dest === root || !isInside(root, dest)) throw new Error('Invalid repository')
  const key = keyOf(ctx.account, teamId, projectId, fullName)
  const current = clones.get(key)

  if (current?.state === 'cloning') return publicState(current)
  const { created } = await preflight(root, dest)
  const controller = new AbortController()
  const entry: Entry = {
    account: accountKey(ctx.account),
    teamId,
    projectId,
    fullName,
    root,
    state: 'cloning',
    controller,
    done: Promise.resolve(),
  }

  entry.done = runClone(teamId, entry, ctx, dest, created, owner, repo)
  clones.set(key, entry)

  return publicState(entry)
}

/** The background clones of a project on this computer, in memory only. */
export function cloneStates(
  account: SignedIn,
  teamId: string,
  projectId: string,
): RepoCloneState[] {
  const id = checkedProjectId(projectId)
  const owner = accountKey(account)

  return [...clones.values()]
    .filter((entry) => entry.account === owner && entry.teamId === teamId && entry.projectId === id)
    .map(publicState)
}

/** Stops a clone that is still running; false when there was none. */
export function cancelClone(
  account: SignedIn,
  teamId: string,
  projectId: string,
  fullName: string,
): boolean {
  if (typeof fullName !== 'string') throw new Error('Invalid repository')
  const parsed = parseGithubRemote(`https://github.com/${fullName}`)

  if (!parsed || `${parsed.owner}/${parsed.repo}` !== fullName)
    throw new Error('Invalid repository')
  const entry = clones.get(keyOf(account, teamId, checkedProjectId(projectId), fullName))

  if (entry?.state !== 'cloning') return false
  entry.controller.abort()

  return true
}

/**
 * Waits for clones running in a project folder that holds `path`. A failed clone or the cap lets
 * the turn go on: a task can still clone the repository by itself.
 */
export async function waitForClones(
  target?: string,
  options: { capMs?: number } = {},
): Promise<void> {
  if (!target) return
  const resolved = path.resolve(target)
  const pending = [...clones.values()]
    .filter((entry) => entry.state === 'cloning' && isInside(entry.root, resolved))
    .map((entry) => entry.done)

  if (pending.length === 0) return
  const cap = options.capMs ?? WAIT_CAP_MS

  if (cap <= 0) return
  let timer: ReturnType<typeof setTimeout> | undefined

  await Promise.race([
    Promise.allSettled(pending),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, cap)
    }),
  ]).finally(() => clearTimeout(timer))
}
