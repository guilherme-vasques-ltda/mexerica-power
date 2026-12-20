import { collapseSpaces } from './parsers-html'
import { readSafeDotPath, renderString } from './template'

import type { ParseResult, RawSearchItem } from './parsers-html'
import type { HttpRecipe, ItemMap } from './schema'

function extractMcpPayload(rawBody: string): Record<string, unknown> | null {
  const trimmed = rawBody.trim()

  if (!trimmed) return null
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)

      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }

  let lastJson: Record<string, unknown> | null = null

  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()

    if (!data || data === '[DONE]') continue
    try {
      const parsed: unknown = JSON.parse(data)

      if (parsed && typeof parsed === 'object') lastJson = parsed as Record<string, unknown>
    } catch {
      continue
    }
  }

  return lastJson
}

function parseSingleExaBlock(block: string): RawSearchItem | null {
  let title = ''
  let url = ''
  let date = ''
  let author = ''
  const snippetLines: string[] = []
  let inText = false

  for (const line of block.split(/\r?\n/)) {
    if (inText) {
      snippetLines.push(line)
      continue
    }
    if (line.startsWith('Title:')) title = line.slice(6).trim()
    else if (line.startsWith('URL:')) url = line.slice(4).trim()
    else if (line.startsWith('Published Date:')) date = line.slice(15).trim()
    else if (line.startsWith('Author:')) author = line.slice(7).trim()
    else if (line.startsWith('Text:')) {
      inText = true
      const rest = line.slice(5).trim()

      if (rest) snippetLines.push(rest)
    }
  }

  if (!title || (!url.startsWith('https://') && !url.startsWith('http://'))) return null

  return {
    title,
    url,
    snippet: snippetLines.join(' ').replaceAll(/\s+/g, ' ').trim(),
    ...(date ? { date } : {}),
    ...(author ? { author } : {}),
  }
}

function parseExaTextBlock(text: string): RawSearchItem[] {
  const blocks = text.split(/\n(?=Title:\s)/g)
  const items: RawSearchItem[] = []

  for (const block of blocks) {
    const parsed = parseSingleExaBlock(block)

    if (parsed) items.push(parsed)
  }

  return items
}

/** Parses Exa MCP JSON-RPC (JSON or SSE) tool responses into normalized search items. */
export function parseExaMcpResult(rawBody: string): ParseResult {
  const rpc = extractMcpPayload(rawBody)

  if (!rpc) return { ok: false, reason: 'invalid_payload', items: [] }
  if (Object.hasOwn(rpc, 'error') && rpc.error) {
    return { ok: false, reason: 'upstream_error', items: [] }
  }

  const result = Object.hasOwn(rpc, 'result') ? rpc.result : undefined

  if (!result || typeof result !== 'object') {
    return { ok: false, reason: 'invalid_payload', items: [] }
  }

  const record = result as Record<string, unknown>

  if (record.isError === true) {
    return { ok: false, reason: 'upstream_error', items: [] }
  }

  const content = Array.isArray(record.content) ? record.content : []
  const items: RawSearchItem[] = []

  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    const text = (part as { text?: unknown }).text

    if (typeof text !== 'string' || !text.trim()) continue
    items.push(...parseExaTextBlock(text))
  }

  return { ok: true, items }
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)

  return ''
}

function asCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined
}

function resolveItemUrl(row: unknown, urlPath: string, fallbackTemplate?: string): string {
  const direct = asString(readSafeDotPath(row, urlPath)).trim()

  if (direct || !fallbackTemplate || !row || typeof row !== 'object') return direct
  const vars: Record<string, string | number | undefined> = {}

  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string' || typeof v === 'number') vars[k] = v
  }

  return renderString(fallbackTemplate, vars).trim()
}

function mapJsonRow(row: unknown, map: ItemMap): RawSearchItem | null {
  const title = collapseSpaces(asString(readSafeDotPath(row, map.title)))
  const url = resolveItemUrl(row, map.url, map.fallbackUrlTemplate)

  if (!title || !url) return null

  const snippet = collapseSpaces(asString(readSafeDotPath(row, map.snippet)))
  const date = map.date ? asString(readSafeDotPath(row, map.date)).trim() : ''
  const author = map.author ? asString(readSafeDotPath(row, map.author)).trim() : ''
  const likes = map.likes ? asCount(readSafeDotPath(row, map.likes)) : undefined
  const comments = map.comments ? asCount(readSafeDotPath(row, map.comments)) : undefined

  return {
    title,
    url,
    snippet,
    ...(date ? { date } : {}),
    ...(author ? { author } : {}),
    ...(likes !== undefined ? { likes } : {}),
    ...(comments !== undefined ? { comments } : {}),
  }
}

/** Extracts items from a JSON API response using the recipe's safe dot-paths. */
export function parseJsonRecipeItems(rawBody: string, recipe: HttpRecipe): ParseResult {
  let parsed: unknown

  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { ok: false, reason: 'invalid_payload', items: [] }
  }

  if (!recipe.resultsPath || !recipe.itemMap) {
    return { ok: false, reason: 'invalid_payload', items: [] }
  }

  const paths = Array.isArray(recipe.resultsPath) ? recipe.resultsPath : [recipe.resultsPath]
  const rows = paths
    .map((path) => readSafeDotPath(parsed, path))
    .find((candidate): candidate is unknown[] => Array.isArray(candidate))

  if (!rows) return { ok: false, reason: 'invalid_payload', items: [] }

  const items: RawSearchItem[] = []

  for (const row of rows) {
    const item = mapJsonRow(row, recipe.itemMap)

    if (item) items.push(item)
  }

  return { ok: true, items }
}
