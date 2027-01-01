import {
  parseInboxContext,
  parseInboxReply,
  parsePersonalInbox,
} from '../../shared/mexerica/personal-inbox-parse.ts'
import {
  inboxMissing,
  isInboxSignInUrl,
  newInitiator,
} from '../../shared/mexerica/personal-inbox.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { appCallbackUrl } from './app-callback.ts'

import type {
  InboxMark,
  InboxReplyOutcome,
  InboxReplyRequest,
  InboxReturn,
  InboxSignInAgain,
  InboxSource,
  PersonalInbox,
} from '../../shared/mexerica/personal-inbox.ts'
import type { SignedIn } from '../account-request.ts'

const HOST = 'personal-inbox-callback'
const PENDING_MS = 10 * 60 * 1000
const WRITE = { retry: false, noRedirect: true } as const
/** Each source is asked in turn by the server, which gives up on a slow one after 20 seconds. */
const READ = { noRedirect: true, timeoutMs: 45_000 } as const

/** The sign-in this app instance started; a newer start replaces it. */
let pending: {
  account: SignedIn
  teamId: string
  source: InboxSource
  initiator: string
  expiresAt: number
  busy?: boolean
} | null = null

const enc = encodeURIComponent
const path = (teamId: string, ...rest: string[]) =>
  [`/teams/${enc(teamId)}/personal-inbox`, ...rest.map(enc)].join('/')

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('The server sent a reply the app does not understand.')

  return value
}

/** Null on a server from before the Inbox had these sources, which shows nothing. */
export async function listPersonalInbox(teamId: string): Promise<PersonalInbox | null> {
  try {
    return parsed(parsePersonalInbox(await call('GET', path(teamId), undefined, READ)))
  } catch (err) {
    if (inboxMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Starts a sign-in and returns the source's page for the system browser. */
export async function startPersonalInbox(
  teamId: string,
  source: InboxSource,
  { accountId, write }: InboxSignInAgain = {},
): Promise<string> {
  const account = await signedIn()
  const initiator = newInitiator()
  const started = await call<{ authorizeUrl?: unknown }>(
    'POST',
    path(teamId, 'start'),
    { source, initiator, ...(accountId && { accountId }), ...(write && { write }) },
    { ...WRITE, account },
  )

  if (!isInboxSignInUrl(started.authorizeUrl)) {
    throw new Error('The server returned a sign-in link the app does not open.')
  }
  pending = { account, teamId, source, initiator, expiresAt: Date.now() + PENDING_MS }

  return started.authorizeUrl
}

export const isPersonalInboxUrl = (rawUrl: string): boolean => appCallbackUrl(rawUrl, HOST) !== null

function current() {
  if (pending && (pending.expiresAt <= Date.now() || pending.account.signal.aborted)) pending = null

  return pending
}

/** Finishes the sign-in the browser returned from; one this instance did not start does nothing. */
export async function completePersonalInboxUrl(rawUrl: string): Promise<InboxReturn | null> {
  const params = appCallbackUrl(rawUrl, HOST)?.searchParams

  if (!params) return null
  const entry = current()
  const [state, code, error] = ['state', 'code', 'error'].map((key) => params.get(key))

  if (!entry) return { error: error ?? 'personal_inbox_not_found' }
  if (entry.busy) return null
  const { teamId, source } = entry

  if (error || !state || !code) {
    pending = null

    return { teamId, source, error: error ?? 'personal_inbox_not_found' }
  }
  entry.busy = true
  try {
    await call(
      'POST',
      path(teamId, 'complete'),
      { state, code, initiator: entry.initiator },
      { ...WRITE, account: entry.account },
    )

    return { teamId, source }
  } catch (err) {
    return { teamId, source, error: atlasErrorInfo(err).code ?? 'complete_failed' }
  } finally {
    if (pending === entry) pending = null
  }
}

/** The code is what tells whether anything was sent; an error loses it on the way to the window. */
async function replied(request: Promise<unknown>): Promise<InboxReplyOutcome> {
  try {
    return parseInboxReply(await request)
  } catch (err) {
    return { error: atlasErrorInfo(err).code ?? 'no_answer' }
  }
}

export const personalInboxChannels = {
  'mexerica:personalInboxStart': async (
    _e: unknown,
    teamId: string,
    source: InboxSource,
    again?: InboxSignInAgain,
  ) => {
    const url = await startPersonalInbox(teamId, source, again)
    // Loaded when used: modules that only read the sign-in's return do not take on the shell.
    const { openExternal } = await import('../main/open-external.ts')

    await openExternal(url)
  },
  'mexerica:personalInboxReply': (
    _e: unknown,
    teamId: string,
    accountId: string,
    { operationId, key, text, shared }: InboxReplyRequest,
  ) =>
    replied(
      call(
        'POST',
        path(teamId, 'accounts', accountId, 'replies'),
        { operationId, key, text, ...(shared && { shared }) },
        { ...WRITE, timeoutMs: READ.timeoutMs },
      ),
    ),
  'mexerica:personalInboxCheckReply': (_e: unknown, teamId: string, operationId: string) =>
    replied(
      call('POST', path(teamId, 'replies', operationId, 'check'), undefined, {
        ...WRITE,
        timeoutMs: READ.timeoutMs,
      }),
    ),
  'mexerica:personalInboxResolveReply': (
    _e: unknown,
    teamId: string,
    operationId: string,
    wasSent: boolean,
  ) =>
    replied(
      call(
        'POST',
        path(teamId, 'replies', operationId, 'resolve'),
        { sent: wasSent },
        { ...WRITE, timeoutMs: READ.timeoutMs },
      ),
    ),
  'mexerica:personalInboxList': (_e: unknown, teamId: string) => listPersonalInbox(teamId),
  'mexerica:personalInboxDisconnect': async (_e: unknown, teamId: string, accountId: string) => {
    const result = await call<{ revoked?: unknown }>(
      'DELETE',
      path(teamId, 'accounts', accountId),
      undefined,
      WRITE,
    )

    return { revoked: result.revoked === true }
  },
  'mexerica:personalInboxMark': async (
    _e: unknown,
    teamId: string,
    { accountId, key, version, action, until }: InboxMark,
  ) => {
    const mark = { accountId, key, version, action, ...(until ? { until } : {}) }

    await call('PUT', path(teamId, 'marks'), mark, WRITE)
  },
  'mexerica:personalInboxFollow': async (
    _e: unknown,
    teamId: string,
    accountId: string,
    key: string,
    following: boolean,
  ) => {
    await call('PUT', path(teamId, 'accounts', accountId, 'follow'), { key, following }, WRITE)
  },
  'mexerica:personalInboxFollowLink': async (
    _e: unknown,
    teamId: string,
    accountId: string,
    link: string,
  ) => {
    try {
      await call('POST', path(teamId, 'accounts', accountId, 'follow-link'), { link }, WRITE)

      return {}
    } catch (err) {
      // The code is what tells the person why; an error loses it on the way to the window.
      return { error: atlasErrorInfo(err).code ?? 'failed' }
    }
  },
  'mexerica:personalInboxAckGap': async (
    _e: unknown,
    teamId: string,
    accountId: string,
    until: string,
  ) => {
    await call('PUT', path(teamId, 'accounts', accountId, 'gap'), { until }, WRITE)
  },
  'mexerica:personalInboxContext': async (
    _e: unknown,
    teamId: string,
    accountId: string,
    key: string,
  ) =>
    parsed(
      parseInboxContext(
        await call(
          'GET',
          `${path(teamId, 'accounts', accountId, 'context')}?key=${enc(key)}`,
          undefined,
          READ,
        ),
      ),
    ),
}
