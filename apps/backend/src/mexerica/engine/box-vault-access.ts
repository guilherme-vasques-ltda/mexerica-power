import { AppError } from '@/lib/errors'
import { liveDevice } from '@/routes/agent/router'

import { authenticateEngineHost, isEngineHostBearer } from './box-host-auth'

import type { MiddlewareHandler } from 'hono'

export const ENGINE_VAULT_ITEM = 'mexerica-engine'
export const boxVaultForbidden = () =>
  new AppError(403, 'box_vault_forbidden', 'This computer cannot access the vault')

export async function vaultDevice(header: string | undefined, live = liveDevice) {
  if (isEngineHostBearer(header)) {
    await authenticateEngineHost(header)
    throw boxVaultForbidden()
  }
  const found = await live(header)

  if (found?.device.box?.credentialScope === 'engine-restricted') throw boxVaultForbidden()

  return found
}

export const denyRestrictedBoxVault: MiddlewareHandler = async (c, next) => {
  await vaultDevice(c.req.header('Authorization'))
  await next()
}
