// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { inspectGit } from '../../project-workspaces/git.ts'
import { workspaceTurnActive } from '../../project-workspaces/turns.ts'
import { githubToken, resolveGithubInstallation } from '../github-git/account.ts'
import { createPull, findOpenPull } from '../github-git/github-api.ts'
import { GithubGitError, localGitPaths, networkGit } from '../github-git/network.ts'
import { githubHttpsUrl, parseGithubRemote } from '../github-git/remote.ts'
import { blockedSecretPaths } from '../github-git/secrets.ts'

import { commitIdentity, needsSignoff } from './commit-identity.ts'
import { pullBody, pullTitle } from './pull-summary.ts'
import { commitSelection, previewSelection, selectionChanged } from './selection.ts'

import type { PublishSelection } from '../../../shared/mexerica/worktree-publish.ts'
import type { SignedIn } from '../../account-request.ts'
import type { StoredWorktree } from '../../project-workspaces/registry.ts'
import type { Worktrees } from '../../project-workspaces/worktrees.ts'
import type { GithubInstallation, GithubToken } from '../github-git/account.ts'
import type { NetworkGitOptions } from '../github-git/network.ts'

export type PublishStep = 'commit' | 'push' | 'review'
export type PublishInput = {
  id: string
  step: PublishStep
  message?: string
  selection?: PublishSelection
  expectedHead?: string
  expectedTarget?: string
}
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

async function checkReady(ctx: PublishContext, record: StoredWorktree) {
  ctx.guard()
  if (record.state !== 'ready' || record.forPlan)
    throw new GithubGitError('unavailable', 'Worktree is unavailable')
  const status = await ctx.store.readStatus(record)

  if (
    !status.head ||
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

type GithubDestination = NonNullable<ReturnType<typeof parseGithubRemote>>
const destinationId = ({ owner, repo }: GithubDestination) => `${owner}/${repo}`.toLowerCase()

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
  input: PublishInput,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const message = validMessage(input.message)
  const selection = input.selection

  if (!selection) throw selectionChanged()
  const sha = await commitSelection({
    record,
    readStatus: () => checkReady(ctx, record),
    guard: ctx.guard,
    selection,
    message,
    signal,
    identity: () =>
      commitIdentity(record.worktreeRoot, async () => {
        const remote = await originUrl(ctx, record).catch(() => null)

        return remote ? (await githubAccess(ctx, remote.owner)).commitCoAuthor : null
      }),
    signoff: () => needsSignoff(record.worktreeRoot),
  })

  ctx.store.invalidateStatus(record.id)

  return { sha }
}

export async function publishPreview(ctx: PublishContext, id: string, signal?: AbortSignal) {
  const initial = ctx.store.get(id)

  return ctx.store.serialize(initial.repositoryId, async () => {
    const record = ctx.store.get(id)

    await checkReady(ctx, record)
    const preview = await previewSelection(record, () => checkReady(ctx, record), signal)
    const remote = await originUrl(ctx, record)

    ctx.guard()

    return remote ? { ...preview, target: destinationId(remote) } : preview
  })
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
  head: string,
  remote: GithubDestination,
  signal?: AbortSignal,
): Promise<PublishResult> {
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
    ['log', '-c', '-z', '--name-only', '--format=', '--ignore-missing', head, ...published],
    { signal },
  )
  const blockedHistory = [...new Set(blockedSecretPaths(history))]

  if (blockedHistory.length)
    throw new GithubGitError('secret-files', 'Some files look like secrets', blockedHistory)
  ctx.guard()

  await networkGit(
    record.worktreeRoot,
    ['push', '--porcelain', '--no-verify', url, `${head}:refs/heads/${record.branch}`],
    network,
  )
  ctx.store.invalidateStatus(record.id)

  return {}
}

async function review(
  ctx: PublishContext,
  record: StoredWorktree,
  expectedHead: string,
  remote: GithubDestination,
  message: string | undefined,
  signal?: AbortSignal,
): Promise<PublishResult> {
  const auth = await githubAccess(ctx, remote.owner)
  const input = {
    owner: remote.owner,
    repo: remote.repo,
    token: auth.token,
    signal,
    fetchImpl: ctx.fetch,
    expectedHead,
  }
  const open = await findOpenPull({ ...input, branch: record.branch, base: record.baseBranch })

  if (open) {
    ctx.guard()
    ctx.store.patch(record.id, { pullUrl: open.url, pullNumber: open.number })
    ctx.store.invalidateStatus(record.id)

    return { pullUrl: open.url, pullNumber: open.number }
  }
  const summary = message?.trim() ? validMessage(message) : undefined
  const title = await pullTitle(record, expectedHead, summary, signal)
  const body = await pullBody(record, expectedHead, signal)

  ctx.guard()
  const created = await createPull({
    ...input,
    title,
    head: record.branch,
    base: record.baseBranch,
    body,
  })

  ctx.guard()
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

    const { head } = await checkReady(ctx, record)
    const step: string = input.step

    if (step === 'commit') return await commit(ctx, record, input, signal)
    if (!head || input.expectedHead !== head) throw selectionChanged()
    const remote = await originUrl(ctx, record)

    if (!remote) throw new GithubGitError('not-github', 'Remote is not a GitHub repository')
    if (input.expectedTarget !== destinationId(remote)) throw selectionChanged()
    if (step === 'push') return await push(ctx, record, head, remote, signal)
    if (step === 'review') return await review(ctx, record, head, remote, input.message, signal)
    throw new GithubGitError('unknown', 'Unknown publish step')
  })
}
