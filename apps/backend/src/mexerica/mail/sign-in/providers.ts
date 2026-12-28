// What signing in needs from each provider. The rest of the flow is the same for all of them.
import { gmailSide } from './gmail'
import { outlookSide } from './outlook'

import type { GoogleFetch } from '../../google-calendar/google-http'
import type { MailAccess, SignInProvider } from '../contract'
import type { MailScope } from '../plugin'
import type { AppError } from '@/lib/errors'

export type OAuthClient = { clientId: string; clientSecret: string }
export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number | null }
export type GivenTokens = Tokens & { scopes: string[] }

export type SignInSide = {
  /** Null while this server does not offer it. */
  client: () => OAuthClient | null
  /** Also has an address for the provider to return to. */
  offered: () => boolean
  off: () => AppError
  /** Switched off for this team or person. Absent when only the whole server can be. */
  suspended?: (scope: MailScope) => Promise<boolean>
  unreachable: () => AppError
  authorizeUrl: (
    client: OAuthClient,
    args: { state: string; verifier: string; access: MailAccess[]; address?: string },
  ) => string
  exchange: (
    client: OAuthClient,
    args: { code: string; verifier: string; access: MailAccess[] },
    fetchImpl?: GoogleFetch,
  ) => Promise<GivenTokens>
  renew: (
    client: OAuthClient,
    args: { refreshToken: string; access: MailAccess[] },
    fetchImpl: GoogleFetch | undefined,
    now: number,
  ) => Promise<GivenTokens>
  /** The renewal failed because the person has to sign in again, not because nobody answered. */
  ended: (error: unknown) => boolean
  /** Of what was asked, what the person really allowed. */
  access: (tokens: GivenTokens, asked: MailAccess[]) => MailAccess[]
  /** The provider's own id for the account and the address of its mailbox. */
  identity: (
    tokens: GivenTokens,
    fetchImpl?: GoogleFetch,
  ) => Promise<{ subject: string; address: string }>
  /** Ending the permission at the provider. Absent when it lets only the person do that. */
  revocation?: {
    now: (
      tokens: Pick<Tokens, 'accessToken' | 'refreshToken'>,
      fetchImpl?: GoogleFetch,
    ) => Promise<boolean>
    later: (scope: MailScope, subject: string, token: string) => Promise<void>
    forget: (subject: string) => Promise<unknown>
  }
}

export const SIDES: Record<SignInProvider, SignInSide> = { gmail: gmailSide, outlook: outlookSide }
