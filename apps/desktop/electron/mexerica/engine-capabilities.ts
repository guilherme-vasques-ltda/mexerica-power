import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'
import { acceptEngineOffer } from '../main/mexerica/engine/activation.ts'
import { serverSupportsEngine } from '../main/mexerica/engine/platform.ts'

import type { SignedIn } from '../account-request.ts'
import type { EngineCapabilities } from '../main/mexerica/engine/platform.ts'

export async function capable(account: SignedIn, recovery = false) {
  if (!MEXERICA_ENGINE_ENABLED) return false
  const features = await callJson<EngineCapabilities>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  ).catch(() => null)

  stillCurrent(account)

  const active = acceptEngineOffer(account.signal, features)

  return active || (recovery && serverSupportsEngine(features, process.platform, true))
}
