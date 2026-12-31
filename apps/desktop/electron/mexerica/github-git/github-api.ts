// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GithubGitError } from './network.ts'

export type GithubPull = { url: string; number: number }

type Input = {
  owner: string
  repo: string
  token: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

type ReviewTarget = Input & { branch: string; base: string; expectedHead: string }
type PullRef = { ref?: string; sha?: string; repo?: { full_name?: string } }

function pullFrom(value: unknown, input: ReviewTarget): GithubPull {
  if (!value || typeof value !== 'object')
    throw new GithubGitError('unknown', 'GitHub answer was invalid')
  const { html_url, number } = value as { html_url?: unknown; number?: unknown }

  if (
    typeof html_url !== 'string' ||
    !html_url.startsWith('https://github.com/') ||
    typeof number !== 'number' ||
    !Number.isSafeInteger(number) ||
    number <= 0
  )
    throw new GithubGitError('unknown', 'GitHub answer was invalid')

  const { head, base, state } = value as { head?: PullRef; base?: PullRef; state?: string }
  const fullName = `${input.owner}/${input.repo}`.toLowerCase()

  if (
    state !== 'open' ||
    html_url.toLowerCase() !== `https://github.com/${fullName}/pull/${number}` ||
    head?.ref !== input.branch ||
    head.sha !== input.expectedHead ||
    base?.ref !== input.base ||
    typeof head.repo?.full_name !== 'string' ||
    head.repo.full_name.toLowerCase() !== fullName ||
    typeof base.repo?.full_name !== 'string' ||
    base.repo.full_name.toLowerCase() !== fullName
  )
    throw new GithubGitError('rejected', 'GitHub returned another review target')

  return { url: html_url, number }
}

async function request(input: Input, path: string, init: RequestInit = {}) {
  const fetchImpl = input.fetchImpl ?? fetch
  let res: Response

  try {
    res = await fetchImpl(`https://api.github.com${path}`, {
      ...init,
      signal: input.signal,
      headers: {
        Authorization: `Bearer ${input.token}`,
        Accept: 'application/vnd.github+json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
  } catch {
    if (input.signal?.aborted) throw new GithubGitError('cancelled', 'Cancelled')
    throw new GithubGitError('network', 'GitHub is unreachable')
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403)
      throw new GithubGitError('auth', 'GitHub authentication failed', undefined, res.status)
    if (res.status === 404)
      throw new GithubGitError(
        'not-found',
        'GitHub repository was not found',
        undefined,
        res.status,
      )
    if (res.status === 409 || res.status === 422)
      throw new GithubGitError('rejected', 'GitHub rejected the request', undefined, res.status)

    throw new GithubGitError('unknown', 'GitHub request failed', undefined, res.status)
  }
  try {
    return (await res.json()) as unknown
  } catch {
    throw new GithubGitError('unknown', 'GitHub answer was invalid')
  }
}

export async function findOpenPull(input: ReviewTarget): Promise<GithubPull | null> {
  const query = new URLSearchParams({
    head: `${input.owner}:${input.branch}`,
    base: input.base,
    state: 'open',
  })
  const data = await request(
    input,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls?${query.toString()}`,
  )

  if (!Array.isArray(data)) throw new GithubGitError('unknown', 'GitHub answer was invalid')
  if (!data.length) return null

  return pullFrom(data[0], input)
}

export async function createPull(
  input: Input & { title: string; head: string; base: string; body: string; expectedHead: string },
): Promise<GithubPull> {
  // Creation accepts a branch name, not a SHA. Check both sides of the POST.
  const branch = input.head.split('/').map(encodeURIComponent).join('/')
  const ref = (await request(
    input,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/git/ref/heads/${branch}`,
  )) as { object?: { sha?: string } } | null

  if (ref?.object?.sha !== input.expectedHead)
    throw new GithubGitError('rejected', 'The remote branch changed before review')

  const data = await request(
    input,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: input.title,
        head: input.head,
        base: input.base,
        body: input.body,
      }),
    },
  )

  return pullFrom(data, { ...input, branch: input.head })
}

export type CreatedRepository = { fullName: string; htmlUrl: string }

export async function createRepository(
  input: Input & { private: boolean; accountType?: 'User' | 'Organization' },
): Promise<CreatedRepository> {
  const path =
    input.accountType === 'Organization'
      ? `/orgs/${encodeURIComponent(input.owner)}/repos`
      : '/user/repos'
  let data: unknown

  try {
    data = await request(input, path, {
      method: 'POST',
      body: JSON.stringify({ name: input.repo, private: input.private, auto_init: false }),
    })
  } catch (error) {
    if (error instanceof GithubGitError) {
      if (error.kind === 'auth')
        throw new GithubGitError(
          'auth',
          "Your GitHub account can't create repositories here. Create it on GitHub and use Clone by link.",
        )
      if (error.status === 422)
        throw new GithubGitError('exists', 'A repository with this name already exists.')
    }
    throw error
  }
  const value = data as { full_name?: unknown; html_url?: unknown } | null

  if (
    !value ||
    typeof value.full_name !== 'string' ||
    value.full_name !== `${input.owner}/${input.repo}` ||
    typeof value.html_url !== 'string' ||
    !value.html_url.startsWith('https://github.com/')
  )
    throw new GithubGitError('unknown', 'GitHub answer was invalid')

  return { fullName: value.full_name, htmlUrl: value.html_url }
}
