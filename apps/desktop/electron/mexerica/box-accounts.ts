import {
  boxAccountsMissing,
  parseBoxAccount,
  parseBoxAccountsState,
} from '../../shared/mexerica/box-accounts.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { parsed, WRITE } from './google-calendar.ts'

import type {
  BoxAccount,
  BoxAccountBind,
  BoxAccountChange,
  BoxAccountsState,
} from '../../shared/mexerica/box-accounts.ts'

const enc = encodeURIComponent

export const boxAccountsPath = (teamId: string, id?: string) =>
  [`/teams/${enc(teamId)}/box-accounts`, ...(id ? [enc(id)] : [])].join('/')

/** The team's computer accounts; null on a server from before them, which hides the card. */
export async function listBoxAccounts(teamId: string): Promise<BoxAccountsState | null> {
  try {
    return parseBoxAccountsState(
      await call('GET', boxAccountsPath(teamId), undefined, { noRedirect: true }),
    )
  } catch (err) {
    if (boxAccountsMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Sends the key to the server once; it is checked with the provider and kept sealed there. */
export const bindBoxAccount = async (teamId: string, bind: BoxAccountBind): Promise<BoxAccount> =>
  parsed(parseBoxAccount(await call('POST', boxAccountsPath(teamId), bind, WRITE)))

export const changeBoxAccount = async (
  teamId: string,
  id: string,
  change: BoxAccountChange,
): Promise<BoxAccount> =>
  parsed(parseBoxAccount(await call('PATCH', boxAccountsPath(teamId, id), change, WRITE)))

export async function removeBoxAccount(teamId: string, id: string): Promise<void> {
  await call('DELETE', boxAccountsPath(teamId, id), undefined, WRITE)
}

export const boxAccountChannels = {
  'mexerica:boxAccountsList': (_e: unknown, teamId: string) => listBoxAccounts(teamId),
  'mexerica:boxAccountBind': (_e: unknown, teamId: string, bind: BoxAccountBind) =>
    bindBoxAccount(teamId, bind),
  'mexerica:boxAccountChange': (
    _e: unknown,
    teamId: string,
    id: string,
    change: BoxAccountChange,
  ) => changeBoxAccount(teamId, id, change),
  'mexerica:boxAccountRemove': (_e: unknown, teamId: string, id: string) =>
    removeBoxAccount(teamId, id),
}
