import {
  DEVICE_APP_ACCESS,
  DEVICE_APP_IDS,
  NO_DEVICE_APPS,
  otherComputers,
  parseAccountDevices,
  parseDeviceAppGrants,
  parseDeviceAppsCapabilities,
  parseDeviceStatus,
  parsePersonalComputers,
} from '../../src/mexerica/device-apps/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { initializedMachineDeviceIds } from '../main/device-identity.ts'

import type {
  AccountDevice,
  DeviceAppAccess,
  DeviceAppGrant,
  DeviceAppId,
  DeviceAppsCapabilities,
  DeviceStatus,
  PersonalComputer,
} from '../../src/mexerica/device-apps/contract.ts'

const ROOT = '/agent/mexerica-device-apps'

/** What the server announces; an old server (404) offers no device app. */
export async function readDeviceAppsCapabilities(): Promise<DeviceAppsCapabilities> {
  try {
    return parseDeviceAppsCapabilities(await callJson('GET', `${ROOT}/capabilities`))
  } catch (err) {
    if (err instanceof AtlasHttpError && err.status === 404) return NO_DEVICE_APPS
    throw err
  }
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null

/** The team and account on screen, refused when the signed-in account is another one by now. */
async function accountOnScreen(teamId: unknown, userId: unknown) {
  if (typeof teamId !== 'string' || !/^[a-f0-9]{24}$/i.test(teamId)) throw new Error('Invalid team')
  const account = await agentAccount()

  if (!account.userId || account.userId !== userId) throw new Error('Account changed')

  return { team: encodeURIComponent(teamId), account }
}

/** One of the person's own lists, as the account on screen, without this computer. */
async function readOwn<T extends { deviceId: string }>(
  list: string,
  parse: (response: unknown) => T[],
  teamId: unknown,
  userId: unknown,
): Promise<T[]> {
  const { team, account } = await accountOnScreen(teamId, userId)
  const localIds = initializedMachineDeviceIds()

  if (!localIds) throw new Error('Missing computer identity')
  const response = await callJson(
    'GET',
    `${ROOT}/${list}?teamId=${team}`,
    undefined,
    10_000,
    account,
  )

  return otherComputers(parse(response), localIds)
}

export const readPersonalComputers = (
  teamId: unknown,
  userId: unknown,
): Promise<PersonalComputer[]> =>
  readOwn('personal-computers', parsePersonalComputers, teamId, userId)

export const readAccountDevices = (teamId: unknown, userId: unknown): Promise<AccountDevice[]> =>
  readOwn('account-devices', parseAccountDevices, teamId, userId)

/** The server waits 10 s for the Mac, so this waits a little longer than that. */
const STATUS_MS = 15_000

/** What macOS allows on another of the person's Macs, asked of that Mac now. */
export async function readDeviceStatus(
  teamId: unknown,
  userId: unknown,
  deviceId: unknown,
): Promise<DeviceStatus> {
  const device = text(deviceId, 200)

  if (!device) throw new Error('Invalid device')
  const { team, account } = await accountOnScreen(teamId, userId)

  return parseDeviceStatus(
    await callJson(
      'GET',
      `${ROOT}/device-status?teamId=${team}&deviceId=${encodeURIComponent(device)}`,
      undefined,
      STATUS_MS,
      account,
    ),
  )
}

/** Skyberga's own chat on this computer, which takes an access of its own. Null without one. */
export async function readSkybergaChat(teamId: unknown, userId: unknown, deviceId: unknown) {
  const device = text(deviceId, 128)

  if (!device) throw new Error('Invalid device')
  const { team, account } = await accountOnScreen(teamId, userId)

  try {
    const chat = await callJson<{ conversationId?: unknown }>(
      'POST',
      `/teams/${team}/skyberga/chat`,
      { deviceId: device },
      10_000,
      account,
    )

    return text(chat?.conversationId, 200)
  } catch (err) {
    if (err instanceof AtlasHttpError && err.status === 404) return null
    throw err
  }
}

/** The person's grants for one bot, or for all when none is named; the server answers only theirs. */
export async function readDeviceAppGrants(botId?: unknown): Promise<DeviceAppGrant[]> {
  const bot = text(botId, 200)

  if (!bot && botId !== undefined) return []

  const response = await callJson<{ grants?: unknown }>(
    'GET',
    bot ? `${ROOT}/grants?botId=${encodeURIComponent(bot)}` : `${ROOT}/grants`,
  )

  if (!Array.isArray(response?.grants)) throw new Error('Device app grants unavailable')

  return parseDeviceAppGrants(response)
}

/** Sets what one bot may do with one app on one device; `none` takes it away. */
export async function setDeviceAppGrant(input: unknown) {
  const value = (input ?? {}) as Record<string, unknown>
  const botId = text(value.botId, 200)
  const deviceId = text(value.deviceId, 200)
  const app = DEVICE_APP_IDS.find((id) => id === value.app)
  const access = DEVICE_APP_ACCESS.find((a) => a === value.access)

  if (!botId || !deviceId || !app || !access) throw new Error('invalid device app grant')

  return await callJson<{ app: DeviceAppId; access: DeviceAppAccess }>('PUT', `${ROOT}/grants`, {
    botId,
    deviceId,
    app,
    access,
  })
}

/** The person's answer to one card, from the app only. */
export async function decideDeviceAppCard(cardId: unknown, decision: unknown) {
  const id = text(cardId, 100)

  if (!id || (decision !== 'approve' && decision !== 'reject'))
    throw new Error('invalid device app decision')

  return await callJson<{ ok: boolean }>(
    'POST',
    `${ROOT}/cards/${encodeURIComponent(id)}/decision`,
    { decision },
  )
}

/** The device apps IPC channels, spread into the app's (main.ts). */
export const deviceAppsChannels = {
  'agent:mexericaDeviceAppsCapabilities': () => readDeviceAppsCapabilities(),
  'agent:mexericaDeviceAppsPersonalComputers': (_e: unknown, teamId: unknown, userId: unknown) =>
    readPersonalComputers(teamId, userId),
  'agent:mexericaDeviceAppsAccountDevices': (_e: unknown, teamId: unknown, userId: unknown) =>
    readAccountDevices(teamId, userId),
  'agent:mexericaDeviceAppsStatus': (
    _e: unknown,
    teamId: unknown,
    userId: unknown,
    deviceId: unknown,
  ) => readDeviceStatus(teamId, userId, deviceId),
  'agent:mexericaDeviceAppsSkyberga': (
    _e: unknown,
    teamId: unknown,
    userId: unknown,
    deviceId: unknown,
  ) => readSkybergaChat(teamId, userId, deviceId),
  'agent:mexericaDeviceAppsGrants': (_e: unknown, botId?: unknown) => readDeviceAppGrants(botId),
  'agent:mexericaDeviceAppsSetGrant': (_e: unknown, input: unknown) => setDeviceAppGrant(input),
  'agent:mexericaDeviceAppsDecide': (_e: unknown, cardId: unknown, decision: unknown) =>
    decideDeviceAppCard(cardId, decision),
}
