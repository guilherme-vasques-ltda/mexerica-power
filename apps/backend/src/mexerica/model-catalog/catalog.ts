import { routePrices } from './prices'

import type { ModelPrice, RoutePrices } from './prices'

/**
 * The public model catalog's rules, with no clock, network or database of its own: what a reading
 * changes, what counts as new, when a model is retired and what could take its place.
 * It is advice about public lists. What a connection really offers stays with the connection.
 */
export const NEW_MODEL_MS = 14 * 24 * 60 * 60 * 1000
export const RETIRE_AFTER_MISSING = 3
/** This many models of one provider missing together look like a failed list, not retirements. */
export const OUTAGE_MODELS = 3
export const OUTAGE_HOLD = 14
const MAX_SUCCESSORS = 10
/** Outside its own line, a model is not replaced by one costing more than this many times as much. */
const MAX_PRICE_RATIO = 2

export type ModelFacts = {
  /** `provider/model`, normalized so both catalogs name a model alike. */
  id: string
  provider: string
  name: string
  contextWindow?: number
  price?: ModelPrice
  prices?: RoutePrices
  /** OpenRouter has no single price for it. */
  variablePrice?: true
  imageInput?: boolean
  releasedAt?: Date
  /** Still listed, but its provider already points elsewhere: never offered as a successor. */
  deprecated?: boolean
}

export type CatalogModel = ModelFacts & {
  firstSeenAt: Date
  lastSeenAt: Date
  /** There since the first reading of its list, so its first sight says nothing about its age. */
  baseline: boolean
  /** Complete readings in a row without it. */
  missing: number
  retiredAt?: Date
}

export type CatalogState = {
  version: number
  readAt: Date
  /** The lists already read once, as `source:provider`. */
  lists: string[]
  models: CatalogModel[]
}

export type SourceReading = {
  source: string
  models: ModelFacts[]
  /** Makers' own prices for models another list names. */
  makerPrices?: ReadonlyMap<string, ModelPrice>
}

/**
 * One name for a model across catalogs and apps: `claude-opus-5.6`, `claude-opus-5-6-20261221`
 * and `Claude-Opus-5-6:batch` are all `claude-opus-5-6`. The Desktop's shared/mexerica/model-catalog.ts
 * does the same; model-catalog.fixture.json there keeps the two alike.
 */
export function normalizeModel(model: string) {
  return model
    .trim()
    .toLowerCase()
    .replace(/\[[^[\]]*\]$/u, '')
    .replace(/:.*/u, '')
    .replaceAll('.', '-')
    .replace(/-(?:20\d{6}|20\d{2}-\d{2}-\d{2})$/u, '')
}

const listOf = (source: string, provider: string) => `${source}:${provider}`

function mergeReadings(readings: readonly SourceReading[]) {
  const seen = new Map<string, { facts: ModelFacts; lists: string[] }>()

  for (const { source, models } of readings) {
    for (const model of models) {
      const list = listOf(source, model.provider)
      const held = seen.get(model.id)

      if (!held) {
        seen.set(model.id, { facts: model, lists: [list] })
        continue
      }
      const { facts, lists } = held

      lists.push(list)
      held.facts = {
        ...facts,
        contextWindow: facts.contextWindow ?? model.contextWindow,
        price: facts.price ?? model.price,
        variablePrice: facts.variablePrice ?? model.variablePrice,
        imageInput:
          facts.imageInput !== undefined &&
          model.imageInput !== undefined &&
          facts.imageInput !== model.imageInput
            ? undefined
            : (facts.imageInput ?? model.imageInput),
        releasedAt: facts.releasedAt ?? model.releasedAt,
      }
    }
  }

  for (const [id, prices] of routePrices(readings)) {
    const held = seen.get(id)

    if (held) held.facts = { ...held.facts, prices }
  }

  return seen
}

/** The catalog after one complete reading of every source. */
export function planReading(
  previous: CatalogState | null,
  readings: readonly SourceReading[],
  now: Date,
): CatalogState {
  const seen = mergeReadings(readings)
  const readLists = new Set(previous?.lists)
  const listed = new Set([...seen.values()].map(({ facts }) => facts.provider))
  const known = new Set<string>()
  const absent = new Map<string, number>()

  for (const model of previous?.models ?? []) {
    known.add(model.id)
    if (!seen.has(model.id) && !model.retiredAt)
      absent.set(model.provider, (absent.get(model.provider) ?? 0) + 1)
  }

  const kept = (previous?.models ?? []).map((model): CatalogModel => {
    const facts = seen.get(model.id)?.facts

    if (facts)
      return {
        ...facts,
        firstSeenAt: model.firstSeenAt,
        baseline: model.baseline,
        lastSeenAt: now,
        missing: 0,
      }
    // A provider with nothing listed says its list failed, not that every model went away.
    if (model.retiredAt || !listed.has(model.provider)) return model
    const missing = model.missing + 1
    const outage = (absent.get(model.provider) ?? 0) >= OUTAGE_MODELS

    return {
      ...model,
      missing,
      ...(missing >= (outage ? OUTAGE_HOLD : RETIRE_AFTER_MISSING) ? { retiredAt: now } : {}),
    }
  })
  const added = [...seen.values()].flatMap(({ facts, lists }): CatalogModel[] =>
    known.has(facts.id)
      ? []
      : [
          {
            ...facts,
            firstSeenAt: now,
            lastSeenAt: now,
            baseline: !lists.some((list) => readLists.has(list)),
            missing: 0,
          },
        ],
  )

  for (const { lists } of seen.values()) for (const list of lists) readLists.add(list)

  return {
    version: (previous?.version ?? 0) + 1,
    readAt: now,
    lists: [...readLists].sort((a, b) => a.localeCompare(b)),
    models: [...kept, ...added],
  }
}

/** Lines that go on under another name: GPT-5.6 is listed as the first GPT Sol. */
const RENAMED: Readonly<Record<string, string>> = { 'openai/gpt': 'openai/gpt-sol' }
const NOT_IN_NAME = new Set(['preview', 'latest', 'exp', 'instruct', 'it'])

/** Made for one job: only its own line leads to it. */
export const SPECIALIZED =
  /(?:^|[-/])(?:audio|cyber|guard|healthcare|image|legal|live|multi-agent|safety|search|translate|tts)(?:-|$)/u

/** A model's line, its name without versions: `anthropic/claude-opus-4-5` → `anthropic/claude-opus`. */
export function lineOf(id: string) {
  const slash = id.indexOf('/')
  const words = id
    .slice(slash + 1)
    .split('-')
    .map((word) => word.replace(/\d.*/u, ''))
    .filter((word) => word && !NOT_IN_NAME.has(word))
  const names = words.filter((word) => word.length > 1)

  return `${id.slice(0, slash)}/${(names.length ? names : words).join('-')}`
}

const versionOf = (id: string) => (id.match(/\d+/gu) ?? []).map(Number)

export function newestFirst(a: ModelFacts, b: ModelFacts) {
  const released = (b.releasedAt?.getTime() ?? 0) - (a.releasedAt?.getTime() ?? 0)

  if (released) return released
  const left = versionOf(a.id)
  const right = versionOf(b.id)

  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (right[at] ?? 0) - (left[at] ?? 0)

    if (difference) return difference
  }

  return a.id < b.id ? -1 : 1
}

function sharedWords(left: string, right: string) {
  const a = left.split(/[-/]/u)
  const b = right.split(/[-/]/u)
  let shared = 0

  while (shared < a.length && a[shared] === b[shared]) shared++

  return shared
}

/**
 * What could take a retired model's place, best first: a known rename, the newest of its line,
 * then the closest name and at last the newest of its provider. The app offers the first one the
 * person's connection really has.
 */
export function successorsOf(model: CatalogModel, models: readonly CatalogModel[]): string[] {
  const line = lineOf(model.id)
  const renamed = RENAMED[line]
  const candidates = models.filter(
    (other) =>
      other.provider === model.provider &&
      other.id !== model.id &&
      !other.retiredAt &&
      !other.missing &&
      !other.deprecated &&
      !(model.releasedAt && other.releasedAt && other.releasedAt < model.releasedAt),
  )
  const sameLine = (wanted: string | undefined) =>
    candidates.filter(({ id }) => lineOf(id) === wanted).sort(newestFirst)
  const others = candidates
    .filter(
      ({ id, price }) =>
        !SPECIALIZED.test(id) &&
        !(model.price && price && price.input > model.price.input * MAX_PRICE_RATIO),
    )
    .sort(
      (a, b) =>
        sharedWords(line, lineOf(b.id)) - sharedWords(line, lineOf(a.id)) ||
        lineOf(a.id).split('-').length - lineOf(b.id).split('-').length ||
        newestFirst(a, b),
    )

  return [
    ...new Set([...sameLine(renamed), ...sameLine(line), ...others].map(({ id }) => id)),
  ].slice(0, MAX_SUCCESSORS)
}

/** The catalog as the apps read it. */
export function catalogView(state: CatalogState, now: Date) {
  return {
    version: state.version,
    readAt: state.readAt.toISOString(),
    models: state.models.map((model) => ({
      id: model.id,
      provider: model.provider,
      name: model.name,
      contextWindow: model.contextWindow ?? null,
      price: model.variablePrice ? null : (model.price ?? null),
      ...(model.prices && { prices: model.prices }),
      ...(model.variablePrice && { variablePrice: true }),
      ...(typeof model.imageInput === 'boolean' && { imageInput: model.imageInput }),
      isNew:
        !model.baseline &&
        !model.retiredAt &&
        now.getTime() - model.firstSeenAt.getTime() < NEW_MODEL_MS,
      retired: Boolean(model.retiredAt),
      ...(model.retiredAt ? { successors: successorsOf(model, state.models) } : {}),
    })),
  }
}
