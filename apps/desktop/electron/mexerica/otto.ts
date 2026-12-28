import { newBotsBody } from '../../shared/mexerica/bot-access.ts'
import {
  ottoMissing,
  parseOttoAccount,
  parseOttoScheduled,
  parseOttoState,
} from '../../shared/mexerica/otto.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { parsed, WRITE } from './google-calendar.ts'

import type { BotAccessChoice } from '../../shared/mexerica/bot-access.ts'
import type { OttoAccount, OttoScheduledPost, OttoState } from '../../shared/mexerica/otto.ts'

const enc = encodeURIComponent

export const ottoPath = (teamId: string, ...rest: string[]) =>
  [`/teams/${enc(teamId)}/otto`, ...rest.map(enc)].join('/')

/** The person's Otto accounts; null on a server from before Otto, which hides the card. */
export async function listOtto(teamId: string): Promise<OttoState | null> {
  try {
    return parseOttoState(await call('GET', ottoPath(teamId), undefined, { noRedirect: true }))
  } catch (err) {
    if (ottoMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

const account = async (method: string, path: string, body?: unknown): Promise<OttoAccount> =>
  parsed(parseOttoAccount(await call(method, path, body, WRITE)))

/** Sends the key to the server once; it is checked with Otto and kept sealed there. */
export const connectOtto = (teamId: string, key: string, name?: string, bots?: BotAccessChoice) =>
  account('POST', ottoPath(teamId, 'accounts'), {
    key,
    ...(name ? { name } : {}),
    ...(bots ? { bots } : {}),
  })

export const renameOtto = (teamId: string, id: string, name: string) =>
  account('PATCH', ottoPath(teamId, 'accounts', id), { name })

export const refreshOtto = (teamId: string, id: string) =>
  account('POST', ottoPath(teamId, 'accounts', id, 'refresh'))

export const setOttoBot = (teamId: string, id: string, botId: string, allowed: boolean) =>
  account(allowed ? 'PUT' : 'DELETE', ottoPath(teamId, 'accounts', id, 'bots', botId))

/** Whether the Bots made later get this account. */
export const setOttoNewBots = (teamId: string, id: string, allowed: boolean) =>
  account('PUT', ottoPath(teamId, 'accounts', id, 'new-bots'), newBotsBody(allowed))

export async function disconnectOtto(teamId: string, id: string): Promise<void> {
  await call('DELETE', ottoPath(teamId, 'accounts', id), undefined, WRITE)
}

/** The scheduled posts for the Calendar; an empty list on a server without Otto. */
export async function ottoScheduled(teamId: string): Promise<OttoScheduledPost[]> {
  try {
    return (
      parseOttoScheduled(
        await call('GET', ottoPath(teamId, 'scheduled'), undefined, { noRedirect: true }),
      ) ?? []
    )
  } catch (err) {
    const info = atlasErrorInfo(err)

    if (ottoMissing(info) || info.code === 'otto_unavailable') return []
    throw err
  }
}

export const ottoChannels = {
  'mexerica:ottoList': (_e: unknown, teamId: string) => listOtto(teamId),
  'mexerica:ottoConnect': (
    _e: unknown,
    teamId: string,
    key: string,
    name?: string,
    bots?: BotAccessChoice,
  ) => connectOtto(teamId, key, name, bots),
  'mexerica:ottoSetNewBots': (_e: unknown, teamId: string, id: string, allowed: boolean) =>
    setOttoNewBots(teamId, id, allowed),
  'mexerica:ottoRename': (_e: unknown, teamId: string, id: string, name: string) =>
    renameOtto(teamId, id, name),
  'mexerica:ottoRefresh': (_e: unknown, teamId: string, id: string) => refreshOtto(teamId, id),
  'mexerica:ottoSetBot': (
    _e: unknown,
    teamId: string,
    id: string,
    botId: string,
    allowed: boolean,
  ) => setOttoBot(teamId, id, botId, allowed),
  'mexerica:ottoDisconnect': (_e: unknown, teamId: string, id: string) =>
    disconnectOtto(teamId, id),
  'mexerica:ottoScheduled': (_e: unknown, teamId: string) => ottoScheduled(teamId),
}
