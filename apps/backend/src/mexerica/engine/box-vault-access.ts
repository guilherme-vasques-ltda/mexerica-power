import { AppError } from '@/lib/errors'
import { liveDevice } from '@/routes/agent/router'

import type { MiddlewareHandler } from 'hono'

export async function vaultDevice(header: string | undefined, live = liveDevice) {
  const found = await live(header)

  if (found?.device.box?.credentialScope === 'engine-restricted')
    throw new AppError(403, 'box_vault_forbidden', 'This computer cannot access the vault')

  return found
}

export const denyRestrictedBoxVault: MiddlewareHandler = async (c, next) => {
  await vaultDevice(c.req.header('Authorization'))
  await next()
}
