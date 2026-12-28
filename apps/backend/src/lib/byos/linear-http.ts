// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { providerFetch } from '@/lib/byos/provider-fetch'

// Linear is a single hosted instance; there is no self-hosted variant and no
// per-binding OAuth client override (unlike GitLab). All requests go here.
// Access tokens live ~24h and refresh tokens rotate on every exchange, so the
// credential handout refreshes ~60s ahead of expiry (mirrors Jira).
export const LINEAR_AUTHORIZE_URL = 'https://linear.app/oauth/authorize'
export const LINEAR_TOKEN_URL = 'https://api.linear.app/oauth/token'
export const LINEAR_GRAPHQL_URL = 'https://api.linear.app/graphql'
export const USER_AGENT = 'mexerica-backend'

export class LinearApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public errorDescription?: string,
  ) {
    super(message)
  }
}

export class LinearOAuthNotConfigured extends Error {
  constructor() {
    super('Linear OAuth is not configured (set LINEAR_OAUTH_CLIENT_ID/SECRET)')
  }
}

export const linearFetch = providerFetch('Linear', LinearApiError)
