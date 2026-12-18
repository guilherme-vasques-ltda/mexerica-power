import { MEXERICA_ENGINE_ENABLED } from '../../../../src/mexerica/availability.ts'

import { serverSupportsEngine } from './platform.ts'

import type { EngineCapabilities } from './platform.ts'
import type { CardId } from '../../../../src/mexerica/connect-ai/connectAiDraft.ts'

const sessions = new WeakSet<AbortSignal>()
const profileSwitch = new WeakSet<AbortSignal>()
const modelList = new WeakSet<AbortSignal>()
const cardsOff = new WeakMap<AbortSignal, ReadonlySet<string>>()

export function engineActive(signal: AbortSignal) {
  return MEXERICA_ENGINE_ENABLED && !signal.aborted && sessions.has(signal)
}

export function profileSwitchEnabled(signal: AbortSignal) {
  return engineActive(signal) && profileSwitch.has(signal)
}

export function modelListEnabled(signal: AbortSignal) {
  return engineActive(signal) && modelList.has(signal)
}

/** A card the server took out of the Engine: no new connection, and saved ones stop. */
export function engineCardsOff(signal: AbortSignal): ReadonlySet<string> {
  return (engineActive(signal) && cardsOff.get(signal)) || new Set()
}

/** What this session's server lets the window offer on top of the profiles. */
export function offerFeatures(signal: AbortSignal) {
  const cardsOff = [...engineCardsOff(signal)] as CardId[]

  return {
    ...(cardsOff.length && { cardsOff }),
    ...(profileSwitchEnabled(signal) && { canSwitchProfiles: true as const }),
    ...(modelListEnabled(signal) && { canChooseModels: true as const }),
  }
}

const offCards = (value: unknown) =>
  new Set(
    Array.isArray(value)
      ? value.filter((card): card is string => typeof card === 'string').slice(0, 100)
      : [],
  )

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
  cardsOff.set(signal, offCards(features?.mexericaEngineCardsOff))

  return engineActive(signal)
}
