// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { containsProviderKey } from '../mexerica/compatible-provider-response.ts'

import type { Modality, Operation } from '../../../shared/mexerica/model-profile/types.ts'

type Row = Record<string, unknown>
export type ModelListFormat =
  | 'opencode'
  | 'workers'
  | 'google'
  | 'bedrock'
  | 'impossibl'
  | 'concentrate'
  | 'anthropic'
  | 'openrouter'
  | 'xai'
  | 'xai-language'
  | 'xai-image'
  | 'xai-video'

export type ModelCatalogDetail = {
  supportsGenerateContent?: boolean
  inputs?: Modality[]
  outputs?: Modality[]
  operations?: Operation[]
  limits?: { contextTokens?: number; inputTokens?: number; outputTokens?: number }
}

export type ModelCatalogKind = 'image' | 'video' | 'audio'

const object = (value: unknown): Row | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : undefined
const validId = (id: unknown, key: string): id is string =>
  typeof id === 'string' && /^[\w.:/@[\]-]{1,200}$/u.test(id) && !containsProviderKey(id, key)

export async function readCatalogJson(response: Response, limit: number): Promise<unknown> {
  if (!response.body) return null
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let body = ''

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    const value = chunk.value as Uint8Array

    size += value.length
    if (size > limit) {
      await reader.cancel()

      return null
    }
    body += decoder.decode(value, { stream: true })
  }

  return JSON.parse(body + decoder.decode()) as unknown
}

const modalities = new Set<Modality>([
  'text',
  'image',
  'audio',
  'video',
  'document',
  'data',
  'vector',
])
const routerLabels = new Map<string, Modality>([
  ['file', 'data'],
  ['embeddings', 'vector'],
  ['rerank', 'data'],
  ['decisions', 'data'],
  ['speech', 'audio'],
  ['transcription', 'text'],
])

function readModalities(
  value: unknown,
  aliases?: ReadonlyMap<string, Modality>,
): Modality[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 16) return undefined
  const normalized = new Set<Modality>()

  for (const item of value as unknown[]) {
    if (typeof item !== 'string') return undefined
    const modality = item === 'pdf' ? 'document' : (aliases?.get(item) ?? (item as Modality))

    if (!modalities.has(modality)) return undefined
    normalized.add(modality)
  }

  return [...normalized]
}

export function catalogKind(outputs: Modality[] | undefined): ModelCatalogKind | undefined {
  if (outputs?.includes('video')) return 'video'
  if (outputs?.includes('image')) return 'image'
  if (outputs?.includes('audio') && !outputs.includes('text')) return 'audio'

  return undefined
}

const positiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

const tokenLimits = (inputTokens: unknown, outputTokens: unknown) => ({
  ...(positiveInt(inputTokens) && { inputTokens }),
  ...(positiveInt(outputTokens) && { outputTokens }),
})
const context = (contextTokens: unknown) => (positiveInt(contextTokens) ? { contextTokens } : {})

function xaiDetail(row: Row, medium?: 'image' | 'video'): ModelCatalogDetail {
  const inputs = readModalities(row.input_modalities)
  const outputs =
    medium && row.output_modalities === undefined ? [medium] : readModalities(row.output_modalities)
  const operations: Operation[] = []

  if (medium && outputs?.includes(medium)) operations.push('generate')
  if (!medium && inputs?.includes('text') && outputs?.length === 1 && outputs[0] === 'text')
    operations.push('chat')

  return { inputs, outputs, operations, limits: context(row.context_length) }
}

const readers: Partial<Record<ModelListFormat, (row: Row) => ModelCatalogDetail>> = {
  openrouter(row) {
    const architecture = object(row.architecture)
    const labels = architecture?.output_modalities
    const operations: Operation[] = []

    if (Array.isArray(labels)) {
      if (labels.includes('embeddings')) operations.push('embed')
      if (labels.includes('speech')) operations.push('speak')
      if (labels.includes('transcription')) operations.push('transcribe')
    }

    return {
      inputs: readModalities(architecture?.input_modalities, routerLabels),
      outputs: readModalities(labels, routerLabels),
      operations,
      limits: {
        ...context(row.context_length),
        ...tokenLimits(null, object(row.top_provider)?.max_completion_tokens),
      },
    }
  },
  anthropic(row) {
    const capabilities = object(row.capabilities)
    const inputs: Modality[] = []

    if (object(capabilities?.image_input)?.supported === true) inputs.push('image')
    if (object(capabilities?.pdf_input)?.supported === true) inputs.push('document')

    return { inputs, limits: tokenLimits(row.max_input_tokens, row.max_tokens) }
  },
  google(row) {
    const methods = row.supportedGenerationMethods

    return {
      supportsGenerateContent: Array.isArray(methods)
        ? methods.includes('generateContent')
        : undefined,
      operations: Array.isArray(methods) && methods.includes('embedContent') ? ['embed'] : [],
      limits: tokenLimits(row.inputTokenLimit, row.outputTokenLimit),
    }
  },
  xai: (row) => ({ limits: context(row.context_length) }),
  'xai-language': (row) => xaiDetail(row),
  'xai-image': (row) => xaiDetail(row, 'image'),
  'xai-video': (row) => xaiDetail(row, 'video'),
}

function providerDetail(row: Row, format?: ModelListFormat): ModelCatalogDetail | undefined {
  const found = format && readers[format]?.(row)

  if (!found) return
  const { inputs, outputs, operations, limits } = found
  const detail = {
    ...(found.supportsGenerateContent !== undefined && {
      supportsGenerateContent: found.supportsGenerateContent,
    }),
    ...(inputs?.length && { inputs }),
    ...(outputs?.length && { outputs }),
    ...(operations?.length && { operations }),
    ...(limits && Object.keys(limits).length && { limits }),
  }

  return Object.keys(detail).length ? detail : undefined
}

const relevant: Partial<Record<ModelListFormat, (row: Row) => boolean>> = {
  workers: (row) => object(row.task)?.name === 'Text Generation',
  google: (row) =>
    Array.isArray(row.supportedGenerationMethods) &&
    row.supportedGenerationMethods.includes('generateContent'),
  bedrock: (row) =>
    row.owned_by !== 'openai' &&
    !(typeof row.id === 'string' && /^(?:openai\.|gpt-)/iu.test(row.id)),
  impossibl: (row) =>
    Array.isArray(row.endpoints) && row.endpoints.includes('/v1/chat/completions'),
  opencode: (row) => Object.hasOwn(object(row.api) ?? {}, 'chat-completions'),
}

function cursor(body: Row, format: ModelListFormat | undefined, key: string) {
  let value: unknown

  if (format === 'google') value = body.nextPageToken
  if (format === 'anthropic' && body.has_more === true) value = body.last_id

  if (
    typeof value !== 'string' ||
    !/^[\w.~+/=-]{1,512}$/u.test(value) ||
    containsProviderKey(value, key)
  )
    return

  return { param: format === 'google' ? 'pageToken' : 'after_id', value }
}

function listRows(body: Row, format?: ModelListFormat) {
  if (format === 'workers') return body.result
  if (format === 'google' || format?.startsWith('xai-')) return body.models

  return body.data
}

function rowId(row: Row | undefined, format?: ModelListFormat) {
  if (format === 'workers') return row?.name
  if (format === 'google' && typeof row?.name === 'string')
    return row.name.replace(/^models\//u, '')

  return row?.id
}

export async function compatibleModels(
  response: Response,
  key: string,
  format?: ModelListFormat,
  discovery = false,
) {
  const body = object(
    await readCatalogJson(response, (format === 'concentrate' ? 4 : 1) * 1024 * 1024),
  )

  if (!body || body.error || body.success === false) return null
  const rows = listRows(body, format)

  if (!Array.isArray(rows)) return null
  const ids = new Set<string>()
  const details = new Map<string, ModelCatalogDetail>()
  const kinds = new Map<string, ModelCatalogKind>()
  const conflicted = new Set<string>()
  const include = format && !(discovery && format === 'google') ? relevant[format] : undefined
  let incomplete = false

  for (const value of rows) {
    const row = object(value)

    if (row && include && !include(row)) continue
    const id = rowId(row, format)

    if (!row || !validId(id, key)) {
      incomplete ||= discovery
      continue
    }
    const detail = discovery ? providerDetail(row, format) : undefined

    if (discovery && ids.has(id) && JSON.stringify(details.get(id)) !== JSON.stringify(detail)) {
      conflicted.add(id)
      details.delete(id)
      kinds.delete(id)
    }
    ids.add(id)
    if (conflicted.has(id)) continue
    if (detail) details.set(id, detail)
    const legacy = object(row.architecture)?.output_modalities
    const outputs = discovery ? detail?.outputs : legacy
    const kind = catalogKind(Array.isArray(outputs) ? outputs : undefined)

    if (kind) kinds.set(id, kind)
  }

  return {
    ids,
    kinds: Object.fromEntries(kinds),
    details,
    conflicts: conflicted,
    partial:
      incomplete ||
      Boolean(body.has_more) ||
      Boolean(body.next) ||
      Boolean(body.nextPageToken) ||
      (format === 'openrouter' &&
        (Boolean(object(body.links)?.next) ||
          (positiveInt(body.total_count) && body.total_count > rows.length))),
    incomplete,
    cursor: cursor(body, format, key),
  }
}
