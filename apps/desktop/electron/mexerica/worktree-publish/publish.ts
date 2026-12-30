// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../main/i18n.ts'
import { inspectGit } from '../../project-workspaces/git.ts'
import { workspaceTurnActive } from '../../project-workspaces/turns.ts'
import { githubToken, resolveGithubInstallation } from '../github-git/account.ts'
import { createPull, findOpenPull } from '../github-git/github-api.ts'
import { GithubGitError, localGit, localGitPaths, networkGit } from '../github-git/network.ts'
import { githubHttpsUrl, parseGithubRemote } from '../github-git/remote.ts'
import { blockedSecretPaths } from '../github-git/secrets.ts'

import { commitIdentity, needsSignoff } from './commit-identity.ts'

import type { SignedIn } from '../../account-request.ts'
import type { StoredWorktree } from '../../project-workspaces/registry.ts'
import type { Worktrees } from '../../project-workspaces/worktrees.ts'
import type { GithubInstallation, GithubToken } from '../github-git/account.ts'
import type { NetworkGitOptions } from '../github-git/network.ts'

export type PublishStep = 'commit' | 'push' | 'review'
export type PublishInput = { id: string; step: PublishStep; message?: string }
export type PublishResult = { sha?: string | null; pullUrl?: string; pullNumber?: number }
export type PublishContext = {
  account: SignedIn
  teamId: string
  store: Worktrees
  guard: () => void
  assertWorkspaceAvailable: (workspace: string) => void
  allowProtocol?: string
  remoteUrl?: string
  fetch?: typeof fetch
  github?: {
    installation?: (
      account: SignedIn,
      teamId: string,
      owner: string,
    ) => Promise<GithubInstallation | null>
    token?: (account: SignedIn, teamId: string, installationId: number) => Promise<GithubToken>
  }
}

function validMessage(raw: string | undefined) {
  if (typeof raw !== 'string') throw new GithubGitError('invalid-message', 'Message is required')
  const message = raw.trim()

  if (!message || message.length > 2000 || message.includes('\0'))
    throw new GithubGitError('invalid-message', 'Message is invalid')

  return message
}

export async function checkReady(ctx: PublishContext, record: StoredWorktree) {
  ctx.guard()
  if (record.state !== 'ready') throw new GithubGitError('unavailable', 'Worktree is unavailable')
  const status = await ctx.store.readStatus(record)

  if (
    status.missing ||
    status.locked ||
    status.operation ||
    status.conflicts.length ||
    status.branch !== record.branch
  )
    throw new GithubGitError('unavailable', 'Worktree is unavailable')
  ctx.assertWorkspaceAvailable(record.worktreeRoot)
  ctx.assertWorkspaceAvailable(record.workspacePath)
  if (record.sessionId && workspaceTurnActive(ctx.account, ctx.teamId, record.sessionId))
    throw new GithubGitError('unavailable', 'Wait for the conversation response to finish')
  ctx.guard()

  return status
}

async function originUrl(ctx: PublishContext, record: StoredWorktree) {
  const project = await ctx.store.project(record.projectId)
  const root = project.git?.root

  if (!root || project.git?.repositoryId !== record.repositoryId)
    throw new GithubGitError('unavailable', 'Repository changed')
  const url = await inspectGit(root, 'config', '--get', 'remote.origin.url').catch(() => '')

  return parseGithubRemote(url.trim())
}

async function githubAccess(ctx: PublishContext, owner: string) {
  const installation = await (ctx.github?.installation ?? resolveGithubInstallation)(
    ctx.account,
    ctx.teamId,
    owner,
  )

  if (!installation) throw new GithubGitError('auth', 'GitHub connection is unavailable')
  const auth = await (ctx.github?.token ?? githubToken)(
    ctx.account,
    ctx.teamId,
    installation.installationId,
  )

  if (!auth.token) throw new GithubGitError('auth', 'GitHub authentication is unavailable')

  return auth
}

async function commit(
  ctx: PublishContext,
  record: StoredWorktree,
  rawMessage: string | undefined,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const message = validMessage(rawMessage)
  const status = await ctx.store.readStatus(record)

  if (!status.dirty) return { sha: null }
  await localGit(record.worktreeRoot, ['add', '-A', '--', '.'], { signal })
  const staged = await localGitPaths(
    record.worktreeRoot,
    ['diff', '--cached', '--name-only', '-z'],
    { signal },
  )

  if (!staged.length) return { sha: null }
  const blocked = blockedSecretPaths(staged)

  if (blocked.length) {
    await localGit(record.worktreeRoot, ['reset', '-q'], { signal })
    throw new GithubGitError('secret-files', 'Some files look like secrets', blocked)
  }
  const identity = await commitIdentity(record.worktreeRoot, async () => {
    const remote = await originUrl(ctx, record).catch(() => null)

    return remote ? (await githubAccess(ctx, remote.owner)).commitCoAuthor : null
  })
  const signoff = await needsSignoff(record.worktreeRoot)
  const args = ['commit', '--no-verify', ...(signoff ? ['--signoff'] : []), '-m', message]

  await localGit(record.worktreeRoot, args, { signal, env: identity })
  const sha = (await localGit(record.worktreeRoot, ['rev-parse', 'HEAD'], { signal })).trim()

  ctx.store.invalidateStatus(record.id)

  return { sha }
}

/** The revisions GitHub already has, as `git log` arguments that leave them out. */
async function publishedRevisions(
  record: StoredWorktree,
  url: string,
  options: NetworkGitOptions,
): Promise<string[]> {
  const listed = await networkGit(record.worktreeRoot, ['ls-remote', '--heads', url], options)
  const heads = new Map(
    [...listed.matchAll(/^([a-f0-9]{40,64})\trefs\/heads\/(.+)$/gmu)].map((m) => [m[2], m[1]]),
  )

  // An empty repository has nothing yet, whatever older remote-tracking refs say.
  if (!heads.size) return []
  const tips = [record.baseBranch, record.branch].flatMap((name) => heads.get(name) ?? [])

  // The remote may be ahead of the last fetch: --ignore-missing skips a tip this clone lacks.
  return ['--not', '--remotes=origin', ...tips]
}

async function push(
  ctx: PublishContext,
  record: StoredWorktree,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const remote = await originUrl(ctx, record)

  if (!remote) throw new GithubGitError('not-github', 'Remote is not a GitHub repository')
  const auth = await githubAccess(ctx, remote.owner)

  await inspectGit(record.worktreeRoot, 'check-ref-format', '--branch', record.branch).catch(() => {
    throw new GithubGitError('rejected', 'Invalid branch name')
  })
  const url = ctx.remoteUrl ?? githubHttpsUrl(remote.owner, remote.repo)
  const network = {
    token: auth.token,
    signal,
    timeoutMs: 120_000,
    ...(ctx.allowProtocol ? { allowProtocol: ctx.allowProtocol } : {}),
  }
  const published = await publishedRevisions(record, url, network)
  // -c lists what a merge itself adds, without the files either parent already has.
  const history = await localGitPaths(
    record.worktreeRoot,
    ['log', '-c', '-z', '--name-only', '--format=', '--ignore-missing', 'HEAD', ...published],
    { signal },
  )
  const blockedHistory = [...new Set(blockedSecretPaths(history))]

  if (blockedHistory.length)
    throw new GithubGitError('secret-files', 'Some files look like secrets', blockedHistory)

  await networkGit(
    record.worktreeRoot,
    ['push', '--porcelain', '--no-verify', url, `HEAD:refs/heads/${record.branch}`],
    network,
  )
  ctx.store.invalidateStatus(record.id)

  return {}
}

async function pullTitle(
  record: StoredWorktree,
  message: string | undefined,
  signal?: AbortSignal,
) {
  if (typeof message === 'string' && message.trim()) {
    const first = validMessage(message).split(/\r?\n/)[0]?.trim() ?? ''

    return first.slice(0, 256)
  }
  const subject = (
    await localGit(record.worktreeRoot, ['log', '-1', '--format=%s'], { signal })
  ).trim()
  const line = subject.split(/\r?\n/)[0]?.trim()

  if (!line) throw new GithubGitError('unknown', 'No commit summary available')

  return line.slice(0, 256)
}

async function pullBody(record: StoredWorktree, signal?: AbortSignal) {
  const log = (
    await localGit(
      record.worktreeRoot,
      ['log', '--format=- %s', '-n', '50', `refs/heads/${record.baseBranch}..HEAD`],
      { signal },
    )
  ).trimEnd()
  const lines = log ? log.split(/\r?\n/).slice(0, 50) : []

  return [t('Changes from {branch}.', { branch: record.branch }), '', ...lines].join('\n').trimEnd()
}

async function review(
  ctx: PublishContext,
  record: StoredWorktree,
  message: string | undefined,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const remote = await originUrl(ctx, record)

  if (!remote) throw new GithubGitError('not-github', 'Remote is not a GitHub repository')
  const auth = await githubAccess(ctx, remote.owner)
  const input = {
    owner: remote.owner,
    repo: remote.repo,
    token: auth.token,
    signal,
    fetchImpl: ctx.fetch,
  }
  const open = await findOpenPull({ ...input, branch: record.branch })

  if (open) {
    ctx.store.patch(record.id, { pullUrl: open.url, pullNumber: open.number })
    ctx.store.invalidateStatus(record.id)

    return { pullUrl: open.url, pullNumber: open.number }
  }
  const title = await pullTitle(record, message, signal)
  const body = await pullBody(record, signal)
  const created = await createPull({
    ...input,
    title,
    head: record.branch,
    base: record.baseBranch,
    body,
  })

  ctx.store.patch(record.id, { pullUrl: created.url, pullNumber: created.number })
  ctx.store.invalidateStatus(record.id)

  return { pullUrl: created.url, pullNumber: created.number }
}

export async function publishStep(
  ctx: PublishContext,
  input: PublishInput,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const initial = ctx.store.get(input.id)

  return await ctx.store.serialize(initial.repositoryId, async () => {
    const record = ctx.store.get(input.id)

    await checkReady(ctx, record)
    const step: string = input.step

    if (step === 'commit') return await commit(ctx, record, input.message, signal)
    if (step === 'push') return await push(ctx, record, signal)
    if (step === 'review') return await review(ctx, record, input.message, signal)

    throw new GithubGitError('unknown', 'Unknown publish step')
  })
}
