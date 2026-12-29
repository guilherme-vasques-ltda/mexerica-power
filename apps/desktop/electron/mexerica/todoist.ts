import { newBotsBody } from '../../shared/mexerica/bot-access.ts'
import {
  parseTodoistAccount,
  parseTodoistLink,
  parseTodoistPreview,
  parseTodoistProjects,
  parseTodoistState,
} from '../../shared/mexerica/todoist-parse.ts'
import {
  isTodoistAuthorizeUrl,
  newInitiator,
  TODOIST_EFFECTS,
  todoistMissing,
} from '../../shared/mexerica/todoist.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { appCallbackUrl } from './app-callback.ts'

import type { BotAccessChoice } from '../../shared/mexerica/bot-access.ts'
import type {
  TodoistDraftAccess,
  TodoistEffect,
  TodoistProjectChoice,
  TodoistPurpose,
  TodoistResolve,
  TodoistReturn,
  TodoistState,
  TodoistSyncChoice,
} from '../../shared/mexerica/todoist.ts'
import type { SignedIn } from '../account-request.ts'

const HOST = 'todoist-callback'
const PENDING_MS = 10 * 60 * 1000
const WRITE = { retry: false, noRedirect: true } as const
/** Reading both sides of a big project takes Todoist several requests. */
const SLOW = { ...WRITE, timeoutMs: 60_000 } as const

/**
 * The sign-in this app instance started. The initiator is drawn fresh for each one and leaves main
 * only to the server, so only this instance can finish it; a newer start replaces it.
 */
let pending: {
  account: SignedIn
  teamId: string
  purpose: TodoistPurpose
  initiator: string
  expiresAt: number
  busy?: boolean
} | null = null

const enc = encodeURIComponent
const path = (teamId: string, ...rest: string[]) =>
  [`/teams/${enc(teamId)}/todoist`, ...rest.map(enc)].join('/')

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('The server sent a reply the app does not understand.')

  return value
}

/** The person's Todoist; null on a server from before it, which hides the card. */
export async function listTodoist(teamId: string): Promise<TodoistState | null> {
  try {
    return parseTodoistState(await call('GET', path(teamId), undefined, { noRedirect: true }))
  } catch (err) {
    if (todoistMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Starts one of the two sign-ins and returns Todoist's page for the system browser. */
export async function startTodoist(
  teamId: string,
  purpose: TodoistPurpose,
  bots?: BotAccessChoice,
): Promise<string> {
  const account = await signedIn()
  const initiator = newInitiator()
  const started = await call<{ authorizeUrl?: unknown }>(
    'POST',
    path(teamId, 'start'),
    { purpose, initiator, ...(bots ? { bots } : {}) },
    { ...WRITE, account },
  )

  if (!isTodoistAuthorizeUrl(started.authorizeUrl)) {
    throw new Error('The server returned a sign-in link the app does not open.')
  }
  pending = { account, teamId, purpose, initiator, expiresAt: Date.now() + PENDING_MS }

  return started.authorizeUrl
}

export const isTodoistUrl = (rawUrl: string): boolean => appCallbackUrl(rawUrl, HOST) !== null

function current() {
  if (pending && (pending.expiresAt <= Date.now() || pending.account.signal.aborted)) pending = null

  return pending
}

/** Finishes the sign-in the browser returned from; one this instance did not start does nothing. */
export async function completeTodoistUrl(rawUrl: string): Promise<TodoistReturn | null> {
  const params = appCallbackUrl(rawUrl, HOST)?.searchParams

  if (!params) return null
  const entry = current()
  const [state, code, error] = ['state', 'code', 'error'].map((key) => params.get(key))

  if (!entry) return { error: error ?? 'todoist_not_found' }
  if (entry.busy) return null
  const { teamId, purpose } = entry

  if (error || !state || !code) {
    pending = null

    return { teamId, error: error ?? 'todoist_not_found', sourcePurpose: purpose }
  }
  entry.busy = true
  try {
    await call(
      'POST',
      path(teamId, 'complete'),
      { state, code, initiator: entry.initiator },
      { ...WRITE, account: entry.account },
    )

    return { teamId, purpose }
  } catch (err) {
    return { teamId, error: atlasErrorInfo(err).code ?? 'complete_failed', sourcePurpose: purpose }
  } finally {
    if (pending === entry) pending = null
  }
}

/** `revoked: false` means Todoist did not confirm, so the person removes the access there too. */
export async function disconnectTodoist(teamId: string, purpose: TodoistPurpose) {
  const result = await call<{ revoked?: unknown }>(
    'DELETE',
    path(teamId, 'connections', purpose),
    undefined,
    WRITE,
  )

  return { revoked: result.revoked === true }
}

const linkFrom = async (reply: Promise<unknown>) => parsed(parseTodoistLink(await reply))

export const todoistChannels = {
  'mexerica:todoistList': (_e: unknown, teamId: string) => listTodoist(teamId),
  'mexerica:todoistDisconnect': (_e: unknown, teamId: string, purpose: TodoistPurpose) =>
    disconnectTodoist(teamId, purpose),
  'mexerica:todoistProjects': async (_e: unknown, teamId: string, purpose: TodoistPurpose) =>
    parsed(
      parseTodoistProjects(
        await call('GET', path(teamId, 'connections', purpose, 'projects'), undefined, {
          noRedirect: true,
        }),
      ),
    ),
  'mexerica:todoistSaveDraftAccess': async (
    _e: unknown,
    teamId: string,
    choice: TodoistDraftAccess,
  ) => parsed(parseTodoistAccount(await call('PUT', path(teamId, 'draft-access'), choice, WRITE))),
  'mexerica:todoistSetProjects': async (
    _e: unknown,
    teamId: string,
    { allProjects, projectIds }: TodoistProjectChoice,
  ) =>
    parsed(
      parseTodoistAccount(
        await call('PUT', path(teamId, 'projects'), { allProjects, projectIds }, WRITE),
      ),
    ),
  'mexerica:todoistSetNewBots': async (_e: unknown, teamId: string, allowed: boolean) =>
    parsed(
      parseTodoistAccount(await call('PUT', path(teamId, 'new-bots'), newBotsBody(allowed), WRITE)),
    ),
  'mexerica:todoistSetBot': async (
    _e: unknown,
    teamId: string,
    botId: string,
    effects: TodoistEffect[],
  ) =>
    parsed(
      parseTodoistAccount(
        await call(
          'PUT',
          path(teamId, 'bots', botId),
          { effects: TODOIST_EFFECTS.filter((effect) => effects.includes(effect)) },
          WRITE,
        ),
      ),
    ),
  'mexerica:todoistPreviewSync': async (
    _e: unknown,
    teamId: string,
    { projectId, listId }: TodoistSyncChoice,
  ) =>
    parsed(
      parseTodoistPreview(
        await call('POST', path(teamId, 'sync', 'preview'), { projectId, listId }, SLOW),
      ),
    ),
  'mexerica:todoistStartSync': (
    _e: unknown,
    teamId: string,
    { projectId, listId, token }: TodoistSyncChoice & { token: string },
  ) => linkFrom(call('POST', path(teamId, 'sync'), { projectId, listId, token }, SLOW)),
  'mexerica:todoistPauseSync': (_e: unknown, teamId: string, paused: boolean) =>
    linkFrom(call('PATCH', path(teamId, 'sync'), { paused }, WRITE)),
  'mexerica:todoistSyncNow': (_e: unknown, teamId: string) =>
    linkFrom(call('POST', path(teamId, 'sync', 'run'), {}, SLOW)),
  'mexerica:todoistResolve': (
    _e: unknown,
    teamId: string,
    { pairId, field, token, keep }: TodoistResolve,
  ) =>
    linkFrom(call('POST', path(teamId, 'sync', 'resolve'), { pairId, field, token, keep }, WRITE)),
  'mexerica:todoistStopSync': async (_e: unknown, teamId: string) => {
    await call('DELETE', path(teamId, 'sync'), undefined, WRITE)
  },
}
