import { signedIn, stillCurrent } from '../account-request.ts'
import { isApprovedBoxOrigin } from '../api-endpoint.ts'
import { call } from '../atlas/client.ts'

import type { AgentDeviceList, AgentDeviceListOptions } from '../../src/api/device-types.ts'
import type { SignedIn } from '../account-request.ts'

function listQuery(metrics: boolean, teamId: string | undefined): string {
  const query = new URLSearchParams()

  if (metrics) query.set('metrics', 'true')
  if (teamId) query.set('teamId', teamId)

  return query.size ? `?${query.toString()}` : ''
}

async function readDeviceList(
  account: SignedIn,
  options?: AgentDeviceListOptions,
): Promise<AgentDeviceList> {
  const approved = isApprovedBoxOrigin(account.api)
  const route = `/agent/devices${listQuery(options?.metrics === true, options?.teamId)}`
  const list = await call<AgentDeviceList | null>('GET', route, undefined, {
    account,
    ...(approved ? { noRedirect: true, retry: false } : {}),
  })

  stillCurrent(account)
  if (!Array.isArray(list?.devices)) throw new Error('Invalid device list')

  const { boxTeamAccountOnly, ...rest } = list

  return {
    ...rest,
    boxAvailable: approved && list.boxAvailable === true,
    ...(approved && boxTeamAccountOnly === true ? { boxTeamAccountOnly: true } : {}),
  }
}

export async function listAgentDevices(options?: AgentDeviceListOptions): Promise<AgentDeviceList> {
  return readDeviceList(await signedIn(), options)
}

export async function requireBoxes(): Promise<SignedIn> {
  const account = await signedIn()

  const list = isApprovedBoxOrigin(account.api) ? await readDeviceList(account) : null

  if (!list?.boxAvailable && !list?.boxTeamAccountOnly)
    throw new Error('Cloud computers are not available on this server')

  return account
}
