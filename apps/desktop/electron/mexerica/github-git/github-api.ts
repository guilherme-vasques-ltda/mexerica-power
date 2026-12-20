// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GithubGitError } from './network.ts'

export type GithubPull = { url: string; number: number }

type Input = {
  owner: string
  repo: string
  token: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  apiBase?: string
}

function pullFrom(value: unknown): GithubPull {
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

  return { url: html_url, number }
}

async function request(input: Input, path: string, init: RequestInit = {}) {
  const base = input.apiBase ?? 'https://api.github.com'
  const fetchImpl = input.fetchImpl ?? fetch
  let res: Response

  try {
    res = await fetchImpl(`${base}${path}`, {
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
      throw new GithubGitError('auth', 'GitHub authentication failed')
    if (res.status === 404) throw new GithubGitError('not-found', 'GitHub repository was not found')
    if (res.status === 409 || res.status === 422)
      throw new GithubGitError('rejected', 'GitHub rejected the request')

    throw new GithubGitError('unknown', 'GitHub request failed')
  }
  try {
    return (await res.json()) as unknown
  } catch {
    throw new GithubGitError('unknown', 'GitHub answer was invalid')
  }
}

export async function findOpenPull(input: Input & { branch: string }): Promise<GithubPull | null> {
  const query = new URLSearchParams({ head: `${input.owner}:${input.branch}`, state: 'open' })
  const data = await request(
    input,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls?${query.toString()}`,
  )

  if (!Array.isArray(data)) throw new GithubGitError('unknown', 'GitHub answer was invalid')
  if (!data.length) return null
  const first: unknown = data[0]

  if (first && typeof first === 'object' && 'head' in first) {
    const head = first.head as { ref?: unknown } | null

    if (head?.ref !== undefined && head.ref !== input.branch) return null
  }

  return pullFrom(first)
}

export async function createPull(
  input: Input & { title: string; head: string; base: string; body: string },
): Promise<GithubPull> {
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

  return pullFrom(data)
}
