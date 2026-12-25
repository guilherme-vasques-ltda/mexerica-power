// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Signing in to a mail account in the browser (MEP-1941): what this app instance started, only it finishes.
import { isGoogleAuthorizeUrl, newInitiator } from '../../shared/mexerica/google-calendar.ts'
import { completeSignInRequest, signInRequest } from '../../shared/mexerica/mail-request.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { appCallbackUrl } from './app-callback.ts'

import type {
  MailAccount,
  SignInInput,
  SignInProvider,
  SignInReturn,
} from '../../shared/mexerica/mail-contract.ts'
import type { MailRequest } from '../../shared/mexerica/mail-request.ts'
import type { SignedIn } from '../account-request.ts'

const HOST = 'mail-sign-in-callback'
const PENDING_MS = 10 * 60 * 1000
const EXPIRED = 'mail_sign_in_expired'

function isMicrosoftAuthorizeUrl(value: unknown): value is string {
  const url = typeof value === 'string' ? URL.parse(value) : null

  return (
    url?.origin === 'https://login.microsoftonline.com' &&
    url.username === '' &&
    url.password === ''
  )
}

/** The only page the app opens for each provider. */
const OPENS: Record<SignInProvider, (url: unknown) => url is string> = {
  gmail: isGoogleAuthorizeUrl,
  outlook: isMicrosoftAuthorizeUrl,
}

/** The initiator never leaves the main process except to the server; a newer start replaces it. */
let pending: {
  account: SignedIn
  userId: string
  teamId: string
  initiator: string
  expiresAt: number
} | null = null

const ask = <T>({ method, path, body, timeoutMs }: MailRequest, account: SignedIn) =>
  callJson(method, path, body, timeoutMs, account) as Promise<T>

/** Starts it and returns the provider's page, for the system browser. */
export async function startMailSignIn(
  userId: string,
  teamId: string,
  input: SignInInput,
): Promise<string> {
  const initiator = newInitiator()
  const request = signInRequest(teamId, input, initiator)
  const account = await agentAccount()

  if (!userId || account.userId !== userId) throw new Error('Mail account changed')
  const { authorizeUrl } = await ask<{ authorizeUrl?: unknown }>(request, account)

  if (!OPENS[input.provider](authorizeUrl))
    throw new Error('The server returned a sign-in link the app does not open.')
  pending = { account, userId, teamId, initiator, expiresAt: Date.now() + PENDING_MS }

  return authorizeUrl
}

export const isMailSignInUrl = (url: string) => appCallbackUrl(url, HOST) !== null

/** The browser came back. One this instance did not start asks the server nothing. */
export async function completeMailSignIn(url: string): Promise<SignInReturn | null> {
  const params = appCallbackUrl(url, HOST)?.searchParams

  if (!params) return null
  const started = pending

  pending = null
  if (!started || started.expiresAt <= Date.now() || started.account.signal.aborted)
    return { error: EXPIRED }
  const { account, userId, teamId, initiator } = started
  const whose = { userId, teamId }
  const [state, code, error] = ['state', 'code', 'error'].map((name) => params.get(name))

  if (error || !state || !code) return { ...whose, error: error ?? EXPIRED }
  try {
    const request = completeSignInRequest(teamId, { state, code, initiator })

    return { ...whose, ...(await ask<{ account: MailAccount }>(request, account)) }
  } catch (failure) {
    const known = failure instanceof AtlasHttpError ? failure.code : undefined

    return { ...whose, error: known ?? 'mail_sign_in_refused' }
  }
}
