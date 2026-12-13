import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'
import { serverSupportsEngine } from '../main/mexerica/engine/platform.ts'

import type { SignedIn } from '../account-request.ts'
import type { EngineCapabilities } from '../main/mexerica/engine/platform.ts'

export async function capable(account: SignedIn, recovery = false) {
  const features = await callJson<EngineCapabilities>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  ).catch(() => null)

  stillCurrent(account)

  return serverSupportsEngine(features, process.platform, recovery)
}
