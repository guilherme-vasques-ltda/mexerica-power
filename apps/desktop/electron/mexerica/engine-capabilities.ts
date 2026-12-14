import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'
import { acceptEngineOffer } from '../main/mexerica/engine/activation.ts'
import { serverSupportsEngine } from '../main/mexerica/engine/platform.ts'
import { screenBuild } from '../main/mexerica/engine/screen-pins.ts'
import {
  resourceTestBuild,
  terminalTestBuild,
  workspaceTestBuild,
} from '../main/mexerica/engine/workspace-test-build.ts'

import type { LocalEngine } from '../../src/mexerica/engine/contract'
import type { SignedIn } from '../account-request.ts'
import type { EngineCapabilities } from '../main/mexerica/engine/platform.ts'

export async function workspaceCapability(account: SignedIn) {
  const features = await callJson<{
    mexericaEngineWorkspace?: unknown
    mexericaEngineResources?: unknown
    mexericaEngineScreen?: unknown
  }>('GET', '/agent/bots/capabilities', undefined, 5000, account).catch(() => null)

  stillCurrent(account)
  if (screenBuild) return features?.mexericaEngineScreen === 1 ? 5 : null
  if (
    features?.mexericaEngineWorkspace === 3 &&
    features.mexericaEngineResources === 1 &&
    resourceTestBuild
  )
    return 4
  if (features?.mexericaEngineWorkspace === 3) return terminalTestBuild ? 3 : 2

  return features?.mexericaEngineWorkspace === 2
    ? 2
    : features?.mexericaEngineWorkspace === 1
      ? 1
      : null
}

export async function withWorkspaceCapability(state: LocalEngine, account: SignedIn) {
  if (!workspaceTestBuild) return state

  return { ...state, workspaceVersion: await workspaceCapability(account) }
}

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
