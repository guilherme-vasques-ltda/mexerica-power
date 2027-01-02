// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Model chooser groups: providers, their origins, and the Vercel Token Pass group on top of the
// Vercel AI Gateway groups. The group is visual only; selecting an item still sends its real value.

import { modelChoiceLabel } from '../../lib/configLabels.ts'
import { isTokenPassModel } from '../connect-ai/vercelTokenPass.ts'

import {
  chatModelOrigin,
  chatModelProvider,
  isVercelAiGateway,
  withoutKeyConnection,
} from './chatModelOrigin.ts'

export const TOKEN_PASS_PREF_KEY = 'mexerica.vercelTokenPass'
export const TOKEN_PASS_GROUP_ID = 'vercel-token-pass'

export type ModelChoice = { value: string; name: string; description?: string }
export type ModelChoiceGroup = { id: string; label: string; items: string[] }
export type ModelChoiceLabels = {
  model: string
  older: string
  other: string
  tokenPass: string
}

export function groupModelChoices({
  choices,
  legacy,
  host,
  activeProvider,
  multipleProviders,
  query,
  labels,
  tokenPassOn,
}: {
  choices: readonly ModelChoice[]
  legacy: ReadonlySet<unknown>
  host?: string
  activeProvider: string | null
  multipleProviders: boolean
  query: string
  labels: ModelChoiceLabels
  tokenPassOn: boolean
}): ModelChoiceGroup[] {
  const groups: ModelChoiceGroup[] = []
  const byId = new Map<string, ModelChoiceGroup>()
  const needle = query.trim().toLowerCase()
  let tokenPass: ModelChoiceGroup | undefined

  for (const choice of choices) {
    const provider = chatModelProvider(choice.name, choice.value, host)

    if (activeProvider !== null && provider !== activeProvider) continue
    const origin = chatModelOrigin(provider, choice.value, host)
    const originLabel = origin === null ? labels.other : origin
    const vercel = tokenPassOn && isVercelAiGateway(provider)
    const pass = vercel && isTokenPassModel(withoutKeyConnection(choice.value))

    if (
      needle &&
      !(pass && labels.tokenPass.toLowerCase().includes(needle)) &&
      ![provider, originLabel ?? '', choice.name, modelChoiceLabel(choice), choice.value].some(
        (text) => text.toLowerCase().includes(needle),
      )
    )
      continue
    if (vercel && !tokenPass) {
      tokenPass = { id: TOKEN_PASS_GROUP_ID, label: labels.tokenPass, items: [] }
      groups.push(tokenPass)
    }
    if (pass) {
      tokenPass?.items.push(choice.value)
      continue
    }
    const isOlder = origin === undefined && legacy.has(choice)
    const id = isOlder ? 'older' : JSON.stringify([provider, origin])
    const group = byId.get(id)

    if (group) {
      group.items.push(choice.value)
      continue
    }
    let label = provider || labels.model

    if (isOlder) label = labels.older
    if (originLabel) label = multipleProviders ? `${provider} · ${originLabel}` : originLabel
    const created = { id, label, items: [choice.value] }

    byId.set(id, created)
    groups.push(created)
  }

  return groups.filter((group) => group.items.length > 0)
}
