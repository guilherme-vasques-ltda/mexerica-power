// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { providerFetch } from '@/lib/byos/provider-fetch'

export const GITHUB_API = 'https://api.github.com'
export const USER_AGENT = 'mexerica-backend'

export class GithubApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public errorDescription?: string,
  ) {
    super(message)
  }
}

export const githubFetch = providerFetch('GitHub', GithubApiError)

// Only plain-object headers: the helpers merge them by spreading, which
// silently drops a `Headers` instance or an entry-pair array.
export type GithubRequestInit = Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }
