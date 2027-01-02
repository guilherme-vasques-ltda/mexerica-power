import {
  parseLinearTaskConfirmation,
  parseLinearTaskPreview,
} from '../../shared/mexerica/linear-task.ts'
import {
  LINEAR_KEY_PREFIX,
  LINEAR_VERBS,
  linearMissing,
  parseLinearAccount,
  parseLinearStatus,
} from '../../shared/mexerica/linear.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import type {
  LinearTaskConfirmInput,
  LinearTaskPreviewInput,
} from '../../shared/mexerica/linear-task.ts'
import type { LinearAccountView, LinearStatus, LinearVerb } from '../../shared/mexerica/linear.ts'

const WRITE = { retry: false, noRedirect: true } as const
const enc = encodeURIComponent

const linearPath = (teamId: string, ...rest: string[]) =>
  [`/teams/${enc(teamId)}/linear`, ...rest.map(enc)].join('/')

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('The server sent a reply the app does not understand.')

  return value
}

const checkedVerbs = (verbs: LinearVerb[]): LinearVerb[] => {
  if (!Array.isArray(verbs) || !verbs.every((verb) => LINEAR_VERBS.includes(verb))) {
    throw new Error('Unknown Linear action.')
  }

  return LINEAR_VERBS.filter((verb) => verbs.includes(verb))
}

/** The person's Linear accounts; null on a server from before the Linear page, which keeps the old one. */
export async function listLinear(teamId: string): Promise<LinearStatus | null> {
  try {
    return parseLinearStatus(await call('GET', linearPath(teamId), undefined, { noRedirect: true }))
  } catch (err) {
    if (linearMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Sends the pasted key to the server once; it is never kept here nor sent back. */
export async function connectLinearKey(teamId: string, key: string): Promise<LinearAccountView> {
  if (typeof key !== 'string' || !key.startsWith(LINEAR_KEY_PREFIX) || key.length > 4096) {
    throw new Error('Paste the key from Linear.')
  }

  return parsed(parseLinearAccount(await call('POST', linearPath(teamId, 'keys'), { key }, WRITE)))
}

export async function renameLinearKey(
  teamId: string,
  keyId: string,
  name: string | null,
): Promise<LinearAccountView> {
  if (typeof keyId !== 'string' || keyId.length === 0) throw new Error('Unknown Linear key.')

  return parsed(
    parseLinearAccount(await call('PATCH', linearPath(teamId, 'keys', keyId), { name }, WRITE)),
  )
}

export async function disconnectLinearKey(teamId: string, keyId: string): Promise<void> {
  if (typeof keyId !== 'string' || keyId.length === 0) throw new Error('Unknown Linear key.')

  await call('DELETE', linearPath(teamId, 'keys', keyId), undefined, WRITE)
}

export async function setLinearBot(
  teamId: string,
  accountId: string,
  botId: string,
  verbs: LinearVerb[],
): Promise<LinearAccountView> {
  if (typeof botId !== 'string' || botId.length === 0) throw new Error('Unknown Bot.')

  return parsed(
    parseLinearAccount(
      await call(
        'PUT',
        linearPath(teamId, 'accounts', accountId, 'bots', botId),
        { verbs: checkedVerbs(verbs) },
        WRITE,
      ),
    ),
  )
}

export async function setLinearNewBots(
  teamId: string,
  accountId: string,
  verbs: LinearVerb[],
): Promise<LinearAccountView> {
  return parsed(
    parseLinearAccount(
      await call(
        'PUT',
        linearPath(teamId, 'accounts', accountId, 'new-bots'),
        { verbs: checkedVerbs(verbs) },
        WRITE,
      ),
    ),
  )
}

export const linearChannels = {
  'mexerica:linearList': (_e: unknown, teamId: string) => listLinear(teamId),
  'mexerica:linearConnectKey': (_e: unknown, teamId: string, key: string) =>
    connectLinearKey(teamId, key),
  'mexerica:linearRenameKey': (_e: unknown, teamId: string, keyId: string, name: string | null) =>
    renameLinearKey(teamId, keyId, name),
  'mexerica:linearDisconnectKey': (_e: unknown, teamId: string, keyId: string) =>
    disconnectLinearKey(teamId, keyId),
  'mexerica:linearSetBot': (
    _e: unknown,
    teamId: string,
    accountId: string,
    botId: string,
    verbs: LinearVerb[],
  ) => setLinearBot(teamId, accountId, botId, verbs),
  'mexerica:linearSetNewBots': (
    _e: unknown,
    teamId: string,
    accountId: string,
    verbs: LinearVerb[],
  ) => setLinearNewBots(teamId, accountId, verbs),
  'mexerica:linearTaskPreview': async (
    _e: unknown,
    teamId: string,
    input: LinearTaskPreviewInput,
  ) =>
    parsed(
      parseLinearTaskPreview(
        await call('POST', linearPath(teamId, 'task', 'preview'), input, WRITE),
      ),
    ),
  'mexerica:linearTaskConfirm': async (
    _e: unknown,
    teamId: string,
    input: LinearTaskConfirmInput,
  ) =>
    parsed(
      parseLinearTaskConfirmation(
        await call('POST', linearPath(teamId, 'task', 'confirm'), input, WRITE),
      ),
    ),
}
