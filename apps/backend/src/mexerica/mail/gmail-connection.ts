// The one way E-mail asks Gmail for something: with the person's own sign-in when the account has one,
// otherwise through the account they already connected to Mexerica Plugins.
import { config } from '@/config'
import { composioPostOnce } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { composioUserId } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { gmailSuspended } from '../gmail-suspension'

import { mailErrors } from './errors'
import { accessFor, askGmail } from './gmail-direct'
import { NETWORK_TIMEOUT_MS } from './network'
import { tokenFor } from './sign-in/grants'

import type { GmailRow } from './accounts'
import type { MailRun, MailScope } from './plugin'
import type { SignInDeps } from './sign-in/grants'
import type { GmailOperation, GmailSuspension } from '../gmail-suspension'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

export type GmailPost = typeof composioPostOnce
export type GmailRequest = {
  method: 'GET' | 'POST'
  path: string
  query?: Record<string, string>
  body?: unknown
}
/** `status` is Gmail's own, or null when the request was refused before it got there. */
export type GmailAnswer = { status: number | null; refusal: number; data: unknown }

export const gmailOffered = () => !!config.byos.composio.apiKey

/** Only this person's, connected in this team, and never one that waits to be connected again. */
async function connections({ teamId, userId }: MailScope) {
  const found = await personalCredentials()
    .find(
      {
        userId,
        teamId,
        provider: 'gmail',
        composioAccountId: { $exists: true },
        reconnectRequiredAt: { $exists: false },
      },
      { projection: { login: 1, composioAccountId: 1 } },
    )
    .sort({ updatedAt: -1 })
    .toArray()

  // Without an address the account was never identified, so it cannot be named here.
  return found.flatMap(({ _id, login, composioAccountId }) =>
    composioAccountId && login.includes('@')
      ? [{ id: _id.toHexString(), address: login.toLowerCase(), composioAccountId }]
      : [],
  )
}

export const gmailAddresses = async (scope: MailScope): Promise<string[]> => [
  ...new Set((await connections(scope)).map(({ address }) => address)),
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parsed(data: unknown): unknown {
  if (typeof data !== 'string') return data
  try {
    return JSON.parse(data) as unknown
  } catch {
    return data
  }
}

type Row = Pick<GmailRow, '_id' | 'provider' | 'teamId' | 'ownerUserId' | 'address' | 'direct'>
type RequestRun = Pick<MailRun, 'signal'> & { beforeSend?: MailRun['guard'] }

export function createGmailConnection(
  post: GmailPost = composioPostOnce,
  suspended: GmailSuspension = gmailSuspended,
  deps: SignInDeps = {},
) {
  /** Each connected address and whether it is switched off, from our own records alone. */
  async function linked(scope: MailScope): Promise<Map<string, boolean>> {
    // The first connection of an address is the one a request would use.
    const found = new Map<string, string>()

    for (const { id, address } of await connections(scope))
      if (!found.has(address)) found.set(address, id)

    return new Map(
      await Promise.all(
        [...found].map(
          async ([address, accountId]) =>
            [address, await suspended({ ...scope, accountId }, 'read')] as const,
        ),
      ),
    )
  }

  /** A token Google no longer takes is renewed once. A send is never asked twice, whatever the answer. */
  async function straight(
    row: Row,
    { signal, beforeSend }: RequestRun,
    what: GmailRequest,
    operation: GmailOperation,
    timeoutMs: number,
  ) {
    // Switched off for the team or the person. A switch on one connection of Connectors is not about this one.
    if (await suspended({ teamId: row.teamId, userId: row.ownerUserId }, operation))
      throw mailErrors.gmailOff()
    const access = accessFor(what)
    const token = await tokenFor(row, access, deps)

    if (beforeSend) await beforeSend()
    const answer = await askGmail(token, what, timeoutMs, signal, deps.fetch)

    if (answer.status !== 401 || access === 'send') return answer

    return askGmail(await tokenFor(row, access, deps, token), what, timeoutMs, signal, deps.fetch)
  }

  /**
   * One request, never repeated. The connection is looked up each time, so one removed, or switched
   * off for the person, stops here at once.
   */
  async function request(
    row: Row,
    run: RequestRun,
    what: GmailRequest,
    operation: GmailOperation = 'read',
    timeoutMs = NETWORK_TIMEOUT_MS,
  ): Promise<GmailAnswer> {
    if (row.direct) return straight(row, run, what, operation, timeoutMs)
    if (run.beforeSend) throw mailErrors.changed()
    const { signal } = run
    const { method, path, query, body } = what
    const scope = { teamId: row.teamId, userId: row.ownerUserId }
    const connection = (await connections(scope)).find(({ address }) => address === row.address)

    if (!connection) throw mailErrors.gmailReconnect()
    if (await suspended({ ...scope, accountId: connection.id }, operation))
      throw mailErrors.gmailOff()
    const { status, json } = await post(
      '/tools/execute/proxy',
      JSON.stringify({
        connected_account_id: connection.composioAccountId,
        user_id: composioUserId(scope.teamId, scope.userId),
        endpoint: `${API}${path}`,
        method,
        ...(body === undefined ? {} : { body }),
        ...(query
          ? {
              parameters: Object.entries(query).map(([name, value]) => ({
                name,
                value,
                type: 'query',
              })),
            }
          : {}),
      }),
      timeoutMs,
      signal,
    )

    if (status < 200 || status >= 300 || !isRecord(json) || typeof json.status !== 'number')
      return { status: null, refusal: status, data: undefined }

    return { status: json.status, refusal: json.status, data: parsed(json.data) }
  }

  /** A request whose answer matters only when Gmail accepted it. */
  async function ask(
    row: Row,
    run: Pick<MailRun, 'signal'>,
    what: GmailRequest,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>> {
    let answer: GmailAnswer

    try {
      answer = await request(row, run, what, 'read', timeoutMs)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw mailErrors.gmailUnreachable()
    }
    const { status, refusal, data } = answer

    if (status !== null && status >= 200 && status < 300) return isRecord(data) ? data : {}
    if (refusal === 429) throw mailErrors.busy()
    if (status === 401 || (status === null && (refusal === 404 || refusal === 410)))
      throw row.direct ? mailErrors.signInAgain() : mailErrors.gmailReconnect()
    if (status === 400 || status === 404) throw mailErrors.notFound()
    throw mailErrors.gmailUnreachable()
  }

  /** The address Gmail itself gives has to be the one the person sees here. */
  async function verify(row: Row, run: Pick<MailRun, 'signal'>) {
    const { emailAddress } = await ask(row, run, { method: 'GET', path: '/profile' })

    if (typeof emailAddress !== 'string' || emailAddress.toLowerCase() !== row.address)
      throw row.direct ? mailErrors.signInAgain() : mailErrors.gmailReconnect()
  }

  /** Whether Gmail is switched off for the person, whatever the connection. */
  const switchedOff = (scope: MailScope, operation: GmailOperation = 'read') =>
    suspended(scope, operation)

  /** Before a send starts, so a draft never leaves its state for a permission nobody gave. */
  async function readyToSend(row: Row, run: Pick<MailRun, 'signal'>) {
    if (row.direct && !row.direct.access.includes('send')) throw mailErrors.accessNeeded('send')
    await verify(row, run)
  }

  return { request, ask, verify, linked, switchedOff, readyToSend }
}

export type GmailConnection = ReturnType<typeof createGmailConnection>
