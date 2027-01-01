// The engines the composer's picker offers in its rail: one per agent kind the person can run, and
// one per Connect your AI card, each with the places (computers or the cloud) it runs on.
import { t } from '../../i18n/index.ts'
import { listedAgents, unavailable } from '../../lib/agentName.ts'
import { AGENT_PROVIDERS, agentProvider } from '../../types/runtime.ts'
import { shownEngineName } from '../engine/builtInName.ts'

import type { RuntimeInstance } from '../../types/runtime'

/** Agent kinds the picker never names: their brand is not shown, only the card they serve. */
const HIDDEN = new Set<string>(['pi'])

export type EnginePlace = {
  instance: RuntimeInstance
  /** The computer's name, or the cloud. */
  label: string
  /** The agent's own name on that computer, when it has more than one of this engine. */
  detail?: string
  /** Why it cannot take the chat now; listed, never picked. */
  blocked: string | null
  /** A computer other than the one the chat runs on now. */
  otherMachine: boolean
  current: boolean
}

export type ChatEngineChoice = {
  key: string
  label: string
  provider: RuntimeInstance['provider']
  /** The runtime whose mark the rail shows: a card's own logo. */
  iconRuntimeId?: string
  current: boolean
  places: EnginePlace[]
}

function machineOf(instance: RuntimeInstance | undefined): string | undefined {
  if (!instance) return undefined
  if (instance.local) return `device:${instance.local.deviceId}`

  return instance.kind === 'managed' ? 'cloud' : `runtime:${instance.id}`
}

function placeLabel(instance: RuntimeInstance): string {
  if (instance.local) return instance.local.deviceLabel
  if (instance.kind === 'managed') return t('Cloud')

  return instance.label
}

function engineKey(instance: RuntimeInstance, cards: ReadonlyMap<string, string>): string {
  return cards.has(instance.id) ? `card:${instance.id}` : `provider:${instance.provider}`
}

function rank(provider: string): number {
  const index = (AGENT_PROVIDERS as readonly string[]).indexOf(provider)

  return index < 0 ? AGENT_PROVIDERS.length : index
}

/**
 * The rail's engines, in the app's agent order, the chat's own marked. Only agents the catalog
 * lists are offered (the same list "Where it runs" shows); the current one stays even when not.
 */
export function chatEngines(
  options: readonly RuntimeInstance[],
  currentId: string | undefined,
  /** Runtime id to card name, for the Connect your AI cards on this computer. */
  cards: ReadonlyMap<string, string> = new Map(),
): ChatEngineChoice[] {
  const current = options.find((instance) => instance.id === currentId)
  const here = machineOf(current)
  const listed = listedAgents(options)
  // One whose model is gone is what the person is leaving.
  const keeps = current && !current.local?.modelOff && !listed.includes(current)
  const offered = keeps ? [current, ...listed] : listed
  const engines = new Map<string, ChatEngineChoice>()

  for (const instance of offered) {
    if (HIDDEN.has(instance.provider) && !cards.has(instance.id)) continue
    const key = engineKey(instance, cards)
    let engine = engines.get(key)

    if (!engine) {
      const card = cards.get(instance.id)

      engine = {
        key,
        label: card ?? agentProvider(instance.provider).label,
        provider: instance.provider,
        ...(card ? { iconRuntimeId: instance.id } : {}),
        current: false,
        places: [],
      }
      engines.set(key, engine)
    }
    const isCurrent = instance.id === currentId

    if (isCurrent) engine.current = true
    engine.places.push({
      instance,
      label: placeLabel(instance),
      blocked: isCurrent ? null : unavailable(instance),
      otherMachine: here !== undefined && machineOf(instance) !== here,
      current: isCurrent,
    })
  }

  for (const engine of engines.values()) {
    const seen = new Map<string, number>()

    for (const place of engine.places) seen.set(place.label, (seen.get(place.label) ?? 0) + 1)
    for (const place of engine.places) {
      const detail = shownEngineName(place.instance.local?.agentLabel ?? place.instance.label)

      if ((seen.get(place.label) ?? 0) > 1 && detail !== place.label) place.detail = detail
    }
    engine.places.sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        Number(a.otherMachine) - Number(b.otherMachine) ||
        Number(a.blocked !== null) - Number(b.blocked !== null),
    )
  }

  return [...engines.values()].sort(
    (a, b) =>
      rank(a.provider) - rank(b.provider) ||
      Number(Boolean(a.iconRuntimeId)) - Number(Boolean(b.iconRuntimeId)) ||
      a.label.localeCompare(b.label),
  )
}

/** The place a preview starts on: the first that can take the chat (they come nearest first). */
export function firstPlace(engine: ChatEngineChoice): string | undefined {
  return (engine.places.find((place) => place.blocked === null) ?? engine.places[0])?.instance.id
}
