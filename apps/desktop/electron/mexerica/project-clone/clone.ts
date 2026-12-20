// Clones a project repository on this computer in the background (MEP-1383): in memory only,
// one entry per account, team, project and repository. The token goes only through the env of
// networkGit, never in argv or on disk. Each clone grows in its own temporary folder beside the
// destination and is moved into place only when it succeeds.
import { lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

import { isInside } from '../../project-workspaces/paths.ts'
import { githubToken, resolveGithubInstallation } from '../github-git/account.ts'
import { GithubGitError, networkGit } from '../github-git/network.ts'
import { githubHttpsUrl, parseGithubRemote } from '../github-git/remote.ts'
import { tooBroad } from '../project-folders-core.ts'

import { assertDestinationFree, placeClone } from './place-clone.ts'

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

export type CloneWaitTurn = { account: SignedIn; teamId?: string; path?: string }

type Entry = {
  account: string
  teamId: string
  projectId: string
  fullName: string
  logicalRoot: string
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

export function repoFullName(value: unknown): { fullName: string; owner: string; repo: string } {
  if (typeof value !== 'string') throw new Error('Invalid repository')
  const parsed = parseGithubRemote(`https://github.com/${value}`)

  if (!parsed || `${parsed.owner}/${parsed.repo}` !== value) throw new Error('Invalid repository')

  return { fullName: value, ...parsed }
}

function checkedFullName(
  fullName: unknown,
  repos: unknown,
): { fullName: string; owner: string; repo: string } {
  const checked = repoFullName(fullName)
  const list = Array.isArray(repos)
    ? repos.filter((item): item is string => typeof item === 'string')
    : []

  if (!list.includes(checked.fullName)) throw new Error('Repository is not part of the project')

  return checked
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

async function runClone(
  teamId: string,
  entry: Entry,
  ctx: CloneContext,
  repo: string,
  owner: string,
) {
  let temp: string | undefined
  let realRoot: string | undefined

  try {
    await mkdir(entry.logicalRoot, { recursive: true })
    const stat = await lstat(entry.logicalRoot)

    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Invalid project directory')
    realRoot = await realpath(entry.logicalRoot)
    if (tooBroad(realRoot)) throw new Error('Choose a folder for this project only')
    entry.root = realRoot
    const dest = path.join(realRoot, repo)

    if (dest === realRoot || !isInside(realRoot, dest)) throw new Error('Invalid repository')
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
    await assertDestinationFree(dest)
    const prefix = path.join(realRoot, `.${repo}.clone-`)

    if (!isInside(realRoot, prefix)) throw new Error('Invalid repository')
    temp = await mkdtemp(prefix)
    if (!isInside(realRoot, temp)) throw new Error('Invalid repository')
    const url = ctx.remoteUrl ? ctx.remoteUrl(owner, repo) : githubHttpsUrl(owner, repo)
    const git = ctx.git ?? networkGit

    await git(realRoot, ['clone', '--no-recurse-submodules', '--', url, temp], {
      token: auth.token,
      signal: entry.controller.signal,
      timeoutMs: ctx.timeoutMs ?? CLONE_TIMEOUT_MS,
      ...(ctx.allowProtocol ? { allowProtocol: ctx.allowProtocol } : {}),
    })
    if (entry.controller.signal.aborted) throw new GithubGitError('cancelled', 'Cancelled')
    await placeClone(realRoot, dest, temp)
    temp = undefined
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
    if (temp && realRoot && temp !== realRoot && isInside(realRoot, temp))
      await rm(temp, { recursive: true, force: true }).catch(() => {})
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
  const logicalRoot = path.resolve(ctx.root)

  if (tooBroad(logicalRoot)) throw new Error('Choose a folder for this project only')
  const key = keyOf(ctx.account, teamId, projectId, fullName)
  const current = clones.get(key)

  if (current?.state === 'cloning') return publicState(current)
  const controller = new AbortController()
  const entry: Entry = {
    account: accountKey(ctx.account),
    teamId,
    projectId,
    fullName,
    logicalRoot,
    root: logicalRoot,
    state: 'cloning',
    controller,
    done: Promise.resolve(),
  }

  clones.set(key, entry)
  entry.done = runClone(teamId, entry, ctx, repo, owner)
  await Promise.resolve()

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
  const { fullName: checked } = repoFullName(fullName)
  const entry = clones.get(keyOf(account, teamId, checkedProjectId(projectId), checked))

  if (entry?.state !== 'cloning') return false
  entry.controller.abort()

  return true
}

/**
 * Waits for clones of the same account and team running in a project folder that holds the turn's
 * path. A failed clone or the cap lets the turn go on: a task can still clone the repository.
 */
export async function waitForClones(
  turn: CloneWaitTurn,
  options: { capMs?: number } = {},
): Promise<void> {
  if (!turn.path || !turn.teamId) return
  const owner = accountKey(turn.account)
  const resolved = path.resolve(turn.path)
  const pending = [...clones.values()]
    .filter(
      (entry) =>
        entry.state === 'cloning' &&
        entry.account === owner &&
        entry.teamId === turn.teamId &&
        (isInside(entry.root, resolved) || isInside(entry.logicalRoot, resolved)),
    )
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
