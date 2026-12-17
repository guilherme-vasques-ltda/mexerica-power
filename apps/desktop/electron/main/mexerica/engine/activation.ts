import { MEXERICA_ENGINE_ENABLED } from '../../../../src/mexerica/availability.ts'

import { serverSupportsEngine } from './platform.ts'

import type { EngineCapabilities } from './platform.ts'

const sessions = new WeakSet<AbortSignal>()
const profileSwitch = new WeakSet<AbortSignal>()
const modelList = new WeakSet<AbortSignal>()

export function engineActive(signal: AbortSignal) {
  return MEXERICA_ENGINE_ENABLED && !signal.aborted && sessions.has(signal)
}

export function profileSwitchEnabled(signal: AbortSignal) {
  return engineActive(signal) && profileSwitch.has(signal)
}

export function modelListEnabled(signal: AbortSignal) {
  return engineActive(signal) && modelList.has(signal)
}

export function acceptEngineOffer(signal: AbortSignal, features: EngineCapabilities | null) {
  if (
    MEXERICA_ENGINE_ENABLED &&
    !signal.aborted &&
    serverSupportsEngine(features, process.platform)
  )
    sessions.add(signal)
  else sessions.delete(signal)

  if (engineActive(signal) && features?.mexericaEngineProfileSwitch === 1) profileSwitch.add(signal)
  else profileSwitch.delete(signal)
  if (engineActive(signal) && features?.mexericaEngineModelList === 1) modelList.add(signal)
  else modelList.delete(signal)

  return engineActive(signal)
}
