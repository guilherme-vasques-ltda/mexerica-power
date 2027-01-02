// The server's public model catalog (MEP-1562): which models are new, which left the public lists
// and what could take their place. It only advises: what a connection offers stays with the
// connection, and nothing here changes anybody's model.

/** US dollars per million tokens. `tiered`: a short conversation's rates, a long one costs more. */
export type ModelPrice = {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  tiered?: true
}

export type CatalogModel = {
  id: string
  provider: string
  name: string
  isNew: boolean
  retired: boolean
  contextWindow?: number
  /** What the maker itself and OpenRouter charge; absent from an older server. */
  prices?: { direct?: ModelPrice; openRouter?: ModelPrice }
  /** OpenRouter has no single price for it. */
  variablePrice?: true
  imageInput?: boolean
  /** Best first, for a retired model. */
  successors: string[]
}

export type ModelCatalogWindowApi = {
  /** The raw answer of the catalog route; null when the server has none. */
  mexericaModelCatalog(teamId: string): Promise<unknown>
}

export async function fetchModelCatalog(teamId: string, read: (path: string) => Promise<unknown>) {
  const features = await read('/agent/bots/capabilities').catch(() => null)

  if ((features as { modelCatalog?: unknown } | null)?.modelCatalog !== 1) return null

  return read(`/teams/${encodeURIComponent(teamId)}/model-catalog`)
}

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

function parsePrice(raw: unknown): ModelPrice | undefined {
  const { input, output, cacheRead, cacheWrite, tiered } = (raw ?? {}) as Record<string, unknown>

  if (!isAmount(input) || !isAmount(output)) return

  return {
    input,
    output,
    ...(isAmount(cacheRead) && { cacheRead }),
    ...(isAmount(cacheWrite) && { cacheWrite }),
    ...(tiered === true && { tiered }),
  }
}

function parseModel(raw: unknown): CatalogModel[] {
  const {
    id,
    provider,
    name,
    isNew,
    retired,
    successors,
    contextWindow,
    prices,
    variablePrice,
    imageInput,
  } = (raw ?? {}) as Record<string, unknown>
  const { direct, openRouter } = (prices ?? {}) as Record<string, unknown>

  if (typeof id !== 'string' || typeof provider !== 'string' || typeof name !== 'string') return []

  return [
    {
      id,
      provider,
      name,
      isNew: isNew === true,
      retired: retired === true,
      ...(typeof contextWindow === 'number' &&
        Number.isSafeInteger(contextWindow) &&
        contextWindow > 0 && { contextWindow }),
      prices: { direct: parsePrice(direct), openRouter: parsePrice(openRouter) },
      ...(variablePrice === true && { variablePrice: true }),
      ...(typeof imageInput === 'boolean' && { imageInput }),
      successors: Array.isArray(successors)
        ? successors.filter((value): value is string => typeof value === 'string')
        : [],
    },
  ]
}

export function parseModelCatalog(raw: unknown): CatalogModel[] {
  const models = (raw as { catalog?: { models?: unknown } | null } | null)?.catalog?.models

  return Array.isArray(models) ? models.flatMap(parseModel) : []
}

/** The server's normalizeModel, kept alike by model-catalog.fixture.json. */
export function normalizeModel(model: string) {
  return model
    .trim()
    .toLowerCase()
    .replace(/\[[^[\]]*\]$/u, '')
    .replace(/:.*/u, '')
    .replaceAll('.', '-')
    .replace(/-(?:20\d{6}|20\d{2}-\d{2}-\d{2})$/u, '')
}
