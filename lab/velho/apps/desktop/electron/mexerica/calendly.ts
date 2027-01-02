import {
  CALENDLY_EFFECTS,
  calendlyMissing,
  parseCalendlyAccount,
  parseCalendlyState,
} from '../../shared/mexerica/calendly.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import type {
  CalendlyAccount,
  CalendlyEffect,
  CalendlyNoticeSwitches,
  CalendlyState,
} from '../../shared/mexerica/calendly.ts'

const WRITE = { retry: false, noRedirect: true } as const
const enc = encodeURIComponent

const calendlyPath = (teamId: string, ...rest: string[]) =>
  [`/teams/${enc(teamId)}/calendly`, ...rest.map(enc)].join('/')

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('The server sent a reply the app does not understand.')

  return value
}

/** The person's Calendly accounts; null on a server from before Calendly, which hides it. */
export async function listCalendly(teamId: string): Promise<CalendlyState | null> {
  try {
    return parseCalendlyState(
      await call('GET', calendlyPath(teamId), undefined, { noRedirect: true }),
    )
  } catch (err) {
    if (calendlyMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Sends the pasted key to the server once; it is never kept here nor sent back. */
export async function connectCalendly(teamId: string, key: string): Promise<CalendlyAccount> {
  if (typeof key !== 'string' || key.length === 0 || key.length > 4096) {
    throw new Error('Paste the key from Calendly.')
  }

  return parsed(
    parseCalendlyAccount(await call('POST', calendlyPath(teamId, 'accounts'), { key }, WRITE)),
  )
}

export async function renameCalendly(
  teamId: string,
  accountId: string,
  name: string | null,
): Promise<CalendlyAccount> {
  return parsed(
    parseCalendlyAccount(
      await call('PATCH', calendlyPath(teamId, 'accounts', accountId), { name }, WRITE),
    ),
  )
}

export async function setCalendlyBot(
  teamId: string,
  accountId: string,
  botId: string,
  effects: CalendlyEffect[],
): Promise<CalendlyAccount> {
  const chosen = CALENDLY_EFFECTS.filter((effect) => effects.includes(effect))

  return parsed(
    parseCalendlyAccount(
      await call(
        'PUT',
        calendlyPath(teamId, 'accounts', accountId, 'bots', botId),
        { effects: chosen },
        WRITE,
      ),
    ),
  )
}

/** Which booking notices of one account the person wants. */
export async function setCalendlyNotices(
  teamId: string,
  accountId: string,
  switches: CalendlyNoticeSwitches,
): Promise<CalendlyAccount> {
  const { booked, canceled, rescheduled } = switches
  const body = { booked, canceled, rescheduled }

  return parsed(
    parseCalendlyAccount(
      await call('PUT', calendlyPath(teamId, 'accounts', accountId, 'notices'), body, WRITE),
    ),
  )
}

export async function disconnectCalendly(teamId: string, accountId: string): Promise<void> {
  await call('DELETE', calendlyPath(teamId, 'accounts', accountId), undefined, WRITE)
}

export const calendlyChannels = {
  'mexerica:calendlyList': (_e: unknown, teamId: string) => listCalendly(teamId),
  'mexerica:calendlyConnect': (_e: unknown, teamId: string, key: string) =>
    connectCalendly(teamId, key),
  'mexerica:calendlyRename': (
    _e: unknown,
    teamId: string,
    accountId: string,
    name: string | null,
  ) => renameCalendly(teamId, accountId, name),
  'mexerica:calendlySetBot': (
    _e: unknown,
    teamId: string,
    accountId: string,
    botId: string,
    effects: CalendlyEffect[],
  ) => setCalendlyBot(teamId, accountId, botId, effects),
  'mexerica:calendlySetNotices': (
    _e: unknown,
    teamId: string,
    accountId: string,
    switches: CalendlyNoticeSwitches,
  ) => setCalendlyNotices(teamId, accountId, switches),
  'mexerica:calendlyDisconnect': (_e: unknown, teamId: string, accountId: string) =>
    disconnectCalendly(teamId, accountId),
}
