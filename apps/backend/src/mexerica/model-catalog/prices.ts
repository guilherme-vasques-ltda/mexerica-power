/** US dollars per million tokens. */
export type ModelPrice = {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  /** The rates of a short conversation: a long one costs more. */
  tiered?: true
}

/** What each route charges: the maker itself, or OpenRouter. */
export type RoutePrices = { direct?: ModelPrice; openRouter?: ModelPrice }

export function priceOf(
  input: number | undefined,
  output: number | undefined,
  cacheRead?: number,
  cacheWrite?: number,
  tiered?: boolean,
): ModelPrice | undefined {
  if (input === undefined || output === undefined) return

  return {
    input,
    output,
    ...(cacheRead === undefined ? {} : { cacheRead }),
    ...(cacheWrite === undefined ? {} : { cacheWrite }),
    ...(tiered ? { tiered: true as const } : {}),
  }
}

/** OpenRouter prices one token, as text; -1 means it varies. */
export function perMillion(value: string | undefined) {
  const price = value === undefined ? Number.NaN : Number(value)

  return Number.isFinite(price) && price >= 0 ? Number((price * 1e6).toFixed(6)) : undefined
}

/** Some prices change with the hour; only those that rise with the prompt are tiers. */
export const risesWithPrompt = (overrides: unknown[] | undefined) =>
  overrides?.some(
    (rule) => Number((rule as { min_prompt_tokens?: unknown })?.min_prompt_tokens) > 0,
  )

/** Each route keeps its own price: none stands in for another's. */
export function routePrices(
  readings: readonly {
    source: string
    models: readonly { id: string; price?: ModelPrice }[]
    makerPrices?: ReadonlyMap<string, ModelPrice>
  }[],
) {
  const prices = new Map<string, RoutePrices>()
  const add = (id: string, price: RoutePrices) => prices.set(id, { ...prices.get(id), ...price })

  for (const { source, models, makerPrices = [] } of readings) {
    for (const [id, direct] of makerPrices) add(id, { direct })
    for (const { id, price } of models)
      if (price) add(id, source === 'openrouter' ? { openRouter: price } : { direct: price })
  }

  return prices
}
