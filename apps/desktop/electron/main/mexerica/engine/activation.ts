import { MEXERICA_ENGINE_ENABLED } from '../../../../src/mexerica/availability.ts'

import { serverSupportsEngine } from './platform.ts'

import type { EngineCapabilities } from './platform.ts'

const sessions = new WeakSet<AbortSignal>()

export function engineActive(signal: AbortSignal) {
  return MEXERICA_ENGINE_ENABLED && !signal.aborted && sessions.has(signal)
}

export function acceptEngineOffer(signal: AbortSignal, features: EngineCapabilities | null) {
  if (
    MEXERICA_ENGINE_ENABLED &&
    !signal.aborted &&
    serverSupportsEngine(features, process.platform)
  )
    sessions.add(signal)
  else sessions.delete(signal)

  return engineActive(signal)
}
