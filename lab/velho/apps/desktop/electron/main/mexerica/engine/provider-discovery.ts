// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import {
  catalogKind,
  compatibleModels,
  readCatalogJson,
} from '../../local-runtime/compatible-model-list.ts'

import type {
  ModelCatalogDetail,
  ModelCatalogKind,
  ModelListFormat,
} from '../../local-runtime/compatible-model-list.ts'

export type ProviderCheckStatus = 'ok' | 'key' | 'restricted' | 'unreached' | 'api' | 'unverified'

export type ModelDiscovery = {
  status: ProviderCheckStatus
  completeness: 'complete' | 'partial' | 'denied' | 'unknown'
  models?: string[]
  details?: Record<string, ModelCatalogDetail>
  kinds?: Record<string, ModelCatalogKind>
}

export const MAX_CATALOG_MODELS = 1000
const MAX_PAGES = 8

export const refused = (response: Response) => response.status === 401 || response.status === 403

export function cancelBody(response: Response) {
  void response.body?.cancel().catch(() => null)
}

export function catalogRefusal(response: Response, format?: ModelListFormat): 'key' | 'api' {
  cancelBody(response)

  return refused(response) || (format === 'google' && response.status === 400) ? 'key' : 'api'
}

export async function catalogFailure(
  response: Response,
  format: ModelListFormat | undefined,
  scoped: boolean,
): Promise<ProviderCheckStatus> {
  if (response.status === 403 && scoped) {
    const body = (await readCatalogJson(response, 4096).catch(() => null)) as {
      error?: { code?: unknown; message?: unknown }
    } | null
    const error = body?.error

    if (error?.code === 'unsupported_country_region_territory') return 'api'
    if (typeof error?.message === 'string' && /\bmissing scopes?\b/iu.test(error.message))
      return 'restricted'

    return 'key'
  }

  return catalogRefusal(response, format)
}

type List = { url: string; format?: ModelListFormat }
type Provider = { id: string; keyPermissions?: boolean }

function discoveryLists(list: List, provider: Provider | undefined): List[] {
  if (provider?.id === 'anthropic') return [{ ...list, format: provider.id }]
  if (provider?.id === 'openrouter') {
    const url = new URL(list.url)

    url.searchParams.set('output_modalities', 'all')

    return [{ url: url.toString(), format: provider.id }]
  }
  if (provider?.id !== 'xai') return [list]
  const root = new URL(list.url).origin

  return [
    { ...list, format: 'xai' },
    { url: `${root}/v1/language-models`, format: 'xai-language' },
    { url: `${root}/v1/image-generation-models`, format: 'xai-image' },
    { url: `${root}/v1/video-generation-models`, format: 'xai-video' },
  ]
}

const agrees = (left?: readonly string[], right?: readonly string[]) =>
  !left || !right || (left.length === right.length && left.every((item) => right.includes(item)))

function mergeDetails(
  a: ModelCatalogDetail | undefined,
  b: ModelCatalogDetail | undefined,
): ModelCatalogDetail | null | undefined {
  if (!a || !b) return a ?? b
  const limits = a.limits ?? {}
  const compatible =
    (a.supportsGenerateContent === undefined ||
      b.supportsGenerateContent === undefined ||
      a.supportsGenerateContent === b.supportsGenerateContent) &&
    agrees(a.inputs, b.inputs) &&
    agrees(a.outputs, b.outputs) &&
    agrees(a.operations, b.operations) &&
    Object.entries(limits).every(([key, value]) => {
      const other = b.limits?.[key as keyof typeof limits]

      return other === undefined || other === value
    })

  if (!compatible) return null

  return {
    ...a,
    ...b,
    ...((a.limits ?? b.limits) && { limits: { ...a.limits, ...b.limits } }),
  }
}

type Page = NonNullable<Awaited<ReturnType<typeof compatibleModels>>>

function catalogAccumulator() {
  const details = new Map<string, ModelCatalogDetail | undefined>()
  const conflicts = new Set<string>()

  return {
    get full() {
      return details.size >= MAX_CATALOG_MODELS
    },
    add(page: Page) {
      let truncated = false

      for (const id of page.ids) {
        if (!details.has(id) && details.size >= MAX_CATALOG_MODELS) {
          truncated = true
          continue
        }
        const detail = mergeDetails(details.get(id), page.details.get(id))

        if (page.conflicts.has(id) || detail === null) conflicts.add(id)
        details.set(id, conflicts.has(id) ? undefined : (detail ?? undefined))
      }

      return truncated
    },
    result(partial: boolean): ModelDiscovery {
      const observed = [...details].filter(
        (entry): entry is [string, ModelCatalogDetail] => entry[1] !== undefined,
      )
      const kinds = observed.flatMap(([id, detail]) => {
        const kind = catalogKind(detail.outputs)

        return kind ? ([[id, kind]] as const) : []
      })

      return {
        status: 'ok',
        completeness: partial ? 'partial' : 'complete',
        models: [...details.keys()],
        ...(observed.length ? { details: Object.fromEntries(observed) } : {}),
        ...(kinds.length ? { kinds: Object.fromEntries(kinds) } : {}),
      }
    },
  }
}

type ListRequest = {
  headers: Record<string, string>
  signal: AbortSignal
  key: string
  scoped: boolean
}

async function readPage(
  { url, format }: List,
  { headers, signal, key, scoped }: ListRequest,
): Promise<{ page: Page } | { status: ProviderCheckStatus }> {
  try {
    signal.throwIfAborted()
    const response = await fetch(url, { headers, signal, redirect: 'manual' })

    if (response.status !== 200) return { status: await catalogFailure(response, format, scoped) }
    const page = await compatibleModels(response, key, format, true).catch(() => null)

    return page ? { page } : { status: signal.aborted ? 'unreached' : 'api' }
  } catch {
    return { status: 'unreached' }
  }
}

export async function discoverModels(
  list: List,
  provider: Provider | undefined,
  headers: Record<string, string>,
  key: string,
  signal: AbortSignal,
): Promise<ModelDiscovery> {
  const catalog = catalogAccumulator()
  const request = { headers, key, signal, scoped: provider?.keyPermissions === true }
  let observed = false
  let partial = provider?.id === 'openrouter' || provider?.id === 'vercel-ai-gateway'
  let status: ProviderCheckStatus = 'api'

  for (const { url, format } of discoveryLists(list, provider)) {
    const seen = new Set<string>()
    let target = url

    for (let index = 0; index < MAX_PAGES; index++) {
      const result = await readPage({ url: target, format }, request)

      if ('status' in result) {
        status = result.status
        if (!observed && (status === 'key' || status === 'restricted'))
          return { status, completeness: 'denied' }
        partial = true
        break
      }
      const { page } = result

      observed = true
      partial = catalog.add(page) || partial || page.incomplete

      if (!page.partial) break
      const next = page.cursor

      if (!next || seen.has(next.value) || catalog.full || index + 1 === MAX_PAGES) {
        partial = true
        break
      }
      seen.add(next.value)
      const nextUrl = new URL(url)

      nextUrl.searchParams.set(next.param, next.value)
      target = nextUrl.toString()
    }
  }

  return observed ? catalog.result(partial) : { status, completeness: 'unknown' }
}
