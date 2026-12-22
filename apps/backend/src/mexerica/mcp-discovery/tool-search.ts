import { protectedForms } from './protected-text'

import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'

export type CatalogTool = { server: string; tool: string; description: string; args: string[] }

export const SEARCH_HIT_CAP = 24

const DESCRIPTION_LIMIT = 180
const IDENTIFIER = /^[A-Za-z0-9_.-]{1,128}$/
const CONTROL_CHAR = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

const compare = (left: string, right: string) =>
  left.localeCompare(right, 'en-US') || (left < right ? -1 : Number(left > right))

export function shortDescription(value: string) {
  return Array.from(value.slice(0, DESCRIPTION_LIMIT * 2))
    .slice(0, DESCRIPTION_LIMIT)
    .join('')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
}

function asRecord(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function catalogTool(
  server: string,
  tool: McpToolDeclaration,
  protectedValues: readonly string[] = [],
): CatalogTool | undefined {
  const hidden = protectedForms(protectedValues)
    .map((value) => value.replace(/\s/gu, ''))
    .filter(Boolean)
  const protectedText = (text: string) => {
    const normalized = text.toLowerCase().replace(/\s/gu, '')

    return hidden.some((value) => normalized.includes(value))
  }

  if (
    !IDENTIFIER.test(server) ||
    !IDENTIFIER.test(tool.name) ||
    protectedText(server) ||
    protectedText(tool.name)
  )
    return
  const schema = asRecord(tool.inputSchema)
  const properties = schema && Object.hasOwn(schema, 'properties') && asRecord(schema.properties)
  const args = properties
    ? Object.keys(properties)
        .filter((name) => name.length <= 128 && !CONTROL_CHAR.test(name) && !protectedText(name))
        .sort(compare)
        .slice(0, 32)
    : []
  const description = tool.description ?? ''

  return {
    server,
    tool: tool.name,
    description: protectedText(description) ? '' : shortDescription(description),
    args,
  }
}

const qualifiedName = ({ server, tool }: CatalogTool) => `${server}__${tool}`

function qualifiedIndex<T extends CatalogTool>(tools: readonly T[]) {
  const index = new Map<string, T | null>()

  for (const tool of tools) {
    if (!IDENTIFIER.test(tool.server) || !IDENTIFIER.test(tool.tool)) continue
    const key = qualifiedName(tool).toLowerCase()

    index.set(key, index.has(key) ? null : tool)
  }

  return index
}

function score(tool: CatalogTool, query: string) {
  const name = qualifiedName(tool).toLowerCase()
  const exact = [name, tool.server.toLowerCase(), tool.tool.toLowerCase()].includes(query)

  return (
    (exact ? 5 : 0) +
    (name.includes(query) ? 3 : 0) +
    (tool.description.toLowerCase().includes(query) ? 1 : 0)
  )
}

export function searchCatalogTools(
  tools: readonly CatalogTool[],
  query = '',
  cap = SEARCH_HIT_CAP,
) {
  const needle = query.trim().toLowerCase()
  const available = [...qualifiedIndex(tools).values()].filter((tool) => tool !== null)
  const servers = [...new Set(available.map((tool) => tool.server))].sort(compare)
  const count = Math.max(0, Math.min(cap, SEARCH_HIT_CAP))
  const hits = available
    .map((tool) => ({ tool, name: qualifiedName(tool), score: needle ? score(tool, needle) : 0 }))
    .filter((item) => !needle || item.score > 0)
    .sort((a, b) => b.score - a.score || compare(a.name, b.name))
    .slice(0, count)
    .map(({ name, tool }) => ({
      name,
      server: tool.server,
      tool: tool.tool,
      description: shortDescription(tool.description),
      args: tool.args,
    }))

  return { catalogSize: available.length, servers, hits }
}

export function resolveCatalogTool<T extends CatalogTool>(
  tools: readonly T[],
  rawName: string,
): T | undefined {
  const key = rawName.trim().toLowerCase()
  const index = qualifiedIndex(tools)

  if (index.has(key)) return index.get(key) ?? undefined
  const matches = tools.filter((tool) => tool.tool.toLowerCase() === key)
  const candidate = matches.length === 1 ? matches[0] : undefined

  return candidate ? (index.get(qualifiedName(candidate).toLowerCase()) ?? undefined) : undefined
}
