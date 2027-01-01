// Finds a connection's models in the public catalog. Anything doubtful matches nothing: then the
// model shows as it always did, neither new nor retired.
import { normalizeModel } from '../../../shared/mexerica/model-catalog.ts'
import { modelChoiceLabel } from '../../lib/configLabels.ts'

import type { CatalogModel } from '../../../shared/mexerica/model-catalog.ts'

export type ModelChoice = { value: string; name: string; description?: string }

/** The catalog by `provider/model`, and by model alone where one provider has that name. */
export type CatalogIndex = {
  byId: ReadonlyMap<string, CatalogModel>
  byName: ReadonlyMap<string, CatalogModel | null>
}

type Match = { model: CatalogModel; route: string; variant: string; retired: boolean }

/** Gateways that name a model by its maker, as the public lists do. */
const GATEWAYS = new Set(['openrouter', 'vercel-ai-gateway', 'vercel'])
const PROVIDER_NAMES = new Map([
  ['xai', 'x-ai'],
  ['zai', 'z-ai'],
  ['mistral', 'mistralai'],
])
/** The providers whose own list is read. For any other, only OpenRouter's says what it stopped. */
const OWN_LIST = new Set(['anthropic', 'openai', 'google'])
/** Claude Code's names for whatever is newest in a family: they move by themselves. */
const CLAUDE_ALIAS = /^(?:opus|sonnet|haiku|fable)(?:\[[^\]]*\])?$/iu

export function indexCatalog(models: readonly CatalogModel[]): CatalogIndex {
  const byName = new Map<string, CatalogModel | null>()

  for (const model of models) {
    const name = model.id.slice(model.id.indexOf('/') + 1)

    byName.set(name, byName.has(name) ? null : model)
  }

  return { byId: new Map(models.map((model) => [model.id, model])), byName }
}

function matchChoice({ byId, byName }: CatalogIndex, choice: ModelChoice): Match | undefined {
  const parts = choice.value.split('/')
  const last = parts.pop() ?? ''
  const route = parts.join('/')
  const variant = /(?::.*)|(?:\[[^[\]]*\]$)/u.exec(last)?.[0] ?? ''
  const found = (model: CatalogModel | null | undefined, retired: boolean) =>
    model ? { model, route, variant, retired: retired && model.retired } : undefined

  if (isClaudeAlias(choice)) {
    const label = modelChoiceLabel(choice).trim().replaceAll(/\s+/gu, '-')

    return found(byId.get(`anthropic/claude-${normalizeModel(label)}`), false)
  }
  if (parts.length === 0) {
    const model = byName.get(normalizeModel(last))

    return found(model, Boolean(model && OWN_LIST.has(model.provider)))
  }
  const gateway = parts.length === 2 && GATEWAYS.has(parts[0]?.toLowerCase() ?? '')

  if (parts.length > 1 && !gateway) return
  const maker = parts.at(-1)?.toLowerCase() ?? ''
  const provider = PROVIDER_NAMES.get(maker) ?? maker

  return found(
    byId.get(`${provider}/${normalizeModel(last)}`),
    OWN_LIST.has(provider) || parts[0]?.toLowerCase() === 'openrouter',
  )
}

export const isClaudeAlias = ({ value }: ModelChoice) => CLAUDE_ALIAS.test(value)

export const isNewModel = (index: CatalogIndex | null, choice: ModelChoice) =>
  Boolean(index && matchChoice(index, choice)?.model.isNew)

/**
 * Rates and limits only apply to the public base model, with no variant. A Claude Code alias counts
 * once the runtime says which version it points to now.
 */
export function publicModelDetails(
  index: CatalogIndex | null,
  choice: ModelChoice,
): CatalogModel | undefined {
  const name = choice.value.split('/').at(-1)?.trim().toLowerCase() ?? ''

  if (!index || name.replaceAll('.', '-') !== normalizeModel(name)) return

  return matchChoice(index, choice)?.model
}

/**
 * What the catalog says of `choice` once its model is retired: the best successor among the models
 * offered by the very same route, so a suggestion never moves anyone to another account or price list.
 */
export function retiredModel<T extends ModelChoice>(
  index: CatalogIndex | null,
  choice: ModelChoice,
  offered: readonly T[],
): { id: string; successor?: T } | undefined {
  if (!index) return
  const match = matchChoice(index, choice)

  if (!match?.retired) return
  const { id, successors } = match.model
  const candidates = offered.flatMap((option) => {
    const other = matchChoice(index, option)

    return other?.route === match.route && !other.model.retired
      ? [{ option, id: other.model.id, variant: other.variant }]
      : []
  })

  for (const wanted of successors) {
    const same = candidates.filter((candidate) => candidate.id === wanted)
    const best =
      same.find(({ variant }) => variant === match.variant) ??
      same.find(({ variant }) => variant === '')

    if (best) return { id, successor: best.option }
  }

  return { id }
}

/** The models to list: a retired one leaves once its successor is there, unless it is in use or kept. */
export function listedModels<T extends ModelChoice>(
  index: CatalogIndex | null,
  choices: readonly T[],
  keep: (choice: T) => boolean,
): T[] {
  return choices.filter(
    (choice) => keep(choice) || !retiredModel(index, choice, choices)?.successor,
  )
}
