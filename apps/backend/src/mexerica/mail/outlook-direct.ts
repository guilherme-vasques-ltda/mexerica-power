// The one way E-mail asks Outlook for something: Microsoft's own API, with the person's own sign-in.
import { AppError } from '@/lib/errors'

import { defaultFetch } from '../google-calendar/google-http'

import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS } from './network'
import { tokenFor } from './sign-in/grants'
import { GRAPH_API } from './sign-in/outlook'

import type { OutlookRow } from './accounts'
import type { MailAccess } from './contract'
import type { MailRun } from './plugin'
import type { SignInDeps } from './sign-in/grants'

/** Without it the name of a message changes each time it goes to another folder. */
export const SAME_NAME = { Prefer: 'IdType="ImmutableId"' }

export type OutlookRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  query?: Record<string, string>
  body?: unknown
  /** A whole message, sent as it is instead of `body`. */
  text?: string
}
type OutlookAnswer = { status: number; data: unknown }
type Run = Pick<MailRun, 'signal'>

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Several requests in one only read when each of them does. */
const onlyReads = (body: unknown) =>
  isRecord(body) &&
  Array.isArray(body.requests) &&
  body.requests.every((each) => isRecord(each) && each.method === 'GET')

/** What the person has to have allowed. Any change that is not a send counts as organizing. */
export function accessFor({ method, path, body }: OutlookRequest): MailAccess {
  if (method === 'GET' || (path === '/$batch' && onlyReads(body))) return 'read'

  return path === '/me/sendMail' || /^\/me\/messages\/[^/]+\/send$/u.test(path)
    ? 'send'
    : 'organize'
}

export function createOutlookConnection(deps: SignInDeps = {}) {
  async function once(
    token: string,
    { method, path, query, body, text }: OutlookRequest,
    signal: AbortSignal,
  ): Promise<OutlookAnswer> {
    const search = query ? `?${new URLSearchParams(query).toString()}` : ''
    const response = await (deps.fetch ?? defaultFetch)(`${GRAPH_API}${path}${search}`, {
      method,
      headers: {
        ...SAME_NAME,
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(text === undefined && body === undefined
          ? {}
          : { 'content-type': text === undefined ? 'application/json' : 'text/plain' }),
      },
      ...(text === undefined
        ? body === undefined
          ? {}
          : { body: JSON.stringify(body) }
        : { body: text }),
      redirect: 'error',
      signal,
    })
    const data: unknown = await response.json().catch(() => undefined)

    return { status: response.status, data }
  }

  /** A token Microsoft no longer takes is renewed once. A send is never asked twice, whatever the answer. */
  async function request(
    row: OutlookRow,
    { signal }: Run,
    what: OutlookRequest,
    timeoutMs = NETWORK_TIMEOUT_MS,
  ): Promise<OutlookAnswer> {
    const access = accessFor(what)
    const limit = () => AbortSignal.any([AbortSignal.timeout(timeoutMs), signal])
    const token = await tokenFor(row, access, deps)
    const answer = await once(token, what, limit())

    if (answer.status !== 401 || access === 'send') return answer

    return once(await tokenFor(row, access, deps, token), what, limit())
  }

  /** A request whose answer matters only when Outlook accepted it. */
  async function ask(row: OutlookRow, run: Run, what: OutlookRequest) {
    let answer: OutlookAnswer

    try {
      answer = await request(row, run, what)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw mailErrors.outlookUnreachable()
    }
    const { status, data } = answer

    if (status >= 200 && status < 300) return isRecord(data) ? data : {}
    if (status === 429) throw mailErrors.busy()
    // The organization can also take back what the person allowed.
    if (status === 401 || status === 403) throw mailErrors.signInAgain()
    if (status === 400 || status === 404) throw mailErrors.notFound()
    throw mailErrors.outlookUnreachable()
  }

  /** The account that answers has to be the one the person signed in to. */
  async function verify(row: OutlookRow, run: Run) {
    const { id } = await ask(row, run, { method: 'GET', path: '/me', query: { $select: 'id' } })

    if (id !== row.direct.subject) throw mailErrors.signInAgain()
  }

  return { request, ask, verify }
}

export type OutlookConnection = ReturnType<typeof createOutlookConnection>

/** What an answer to the one request that sends says about the message. */
export function sentState({ status }: OutlookAnswer): 'taken' | 'refused' | 'uncertain' {
  if (status >= 200 && status < 300) return 'taken'

  return status >= 400 && status < 500 && status !== 408 ? 'refused' : 'uncertain'
}

/** Refused here, before anything left; any other failure may have come after Microsoft took it. */
export const failedState = (error: unknown): 'refused' | 'uncertain' =>
  error instanceof AppError && error.code.startsWith('mail_') ? 'refused' : 'uncertain'
