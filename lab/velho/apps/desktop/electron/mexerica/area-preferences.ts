import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { appWindow } from './app-window.ts'

import type {
  AreasReply,
  AreasRequest,
  AreasScope,
} from '../../../../packages/personal-areas/src/areas.ts'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

const KEY = /^[a-z][a-z0-9-]{0,31}$/u
const keys = (value: unknown): string[] | null =>
  Array.isArray(value) &&
  value.length <= 20 &&
  value.every((item) => typeof item === 'string' && KEY.test(item))
    ? (value as string[])
    : null

/** The signed-in person's hidden areas, read from or written to their own server. */
export async function areaPreferences(
  scope: AreasScope,
  request: AreasRequest,
  account: () => Promise<SignedIn> = signedIn,
): Promise<AreasReply> {
  const put = request?.kind === 'put'
  const body = put ? keys(request.hidden) : null

  if (!put && request?.kind !== 'get') return { ok: false, status: 404 }
  if (put && !body) return { ok: false, status: 400 }
  let current: SignedIn

  try {
    current = await account()
  } catch {
    return { ok: false, status: 401 }
  }
  if (scope?.server !== current.api || scope.userId !== current.userId)
    return { ok: false, status: 404 }
  try {
    const response = await fetch(`${current.api}/mexerica-areas`, {
      method: put ? 'PUT' : 'GET',
      headers: {
        Authorization: `Bearer ${current.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(put ? { 'Content-Type': 'application/json' } : {}),
      },
      body: put ? JSON.stringify({ hidden: body }) : undefined,
      signal: accountSignal(current, 15_000),
      cache: 'no-store',
      redirect: 'error',
    })
    const value = (await response.json().catch(() => null)) as { hidden?: unknown } | null

    stillCurrent(current)
    if (!response.ok) return { ok: false, status: response.status }
    const hidden = keys(value?.hidden)

    return hidden ? { ok: true, hidden } : { ok: false, status: 0 }
  } catch {
    return { ok: false, status: current.signal.aborted ? 401 : 0 }
  }
}

export const areaPreferenceChannels = {
  'mexerica:areas': (
    event: IpcMainInvokeEvent,
    scope: AreasScope,
    request: AreasRequest,
  ): Promise<AreasReply> =>
    appWindow(event)
      ? areaPreferences(scope, request)
      : Promise.resolve({ ok: false, status: 401 }),
}
