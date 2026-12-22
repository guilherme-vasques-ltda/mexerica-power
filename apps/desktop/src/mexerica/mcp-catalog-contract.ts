import { toolRiskField } from './outside-signals/tool-risk.ts'

import type { ToolRisk } from './outside-signals/tool-risk.ts'

export type CatalogChoice = 'allow' | 'reject'

export type CatalogCard = {
  version: 1
  nonce: string
  waitId: string
  server: string
  tool: string
  arguments: Record<string, unknown>
  afterRead: boolean
  externalRead?: boolean
  ordinary?: boolean
  risk?: ToolRisk
}

const tools = new Set(['resolve-library-id', 'query-docs', 'firecrawl_search'])
const IDENTIFIER = /^[a-z0-9_.-]{1,128}$/iu

const displayable = (value: unknown, depth = 0): boolean => {
  if (depth > 8) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) return true
  if (Array.isArray(value))
    return value.length <= 128 && value.every((entry) => displayable(entry, depth + 1))

  return Boolean(
    value &&
    typeof value === 'object' &&
    Object.values(value).every((entry) => displayable(entry, depth + 1)),
  )
}

export function catalogCardOf(value: unknown): CatalogCard | undefined {
  if (!value || typeof value !== 'object') return
  const card = value as Partial<CatalogCard>

  if (
    card.version !== 1 ||
    typeof card.nonce !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(card.nonce) ||
    typeof card.waitId !== 'string' ||
    card.waitId === card.nonce ||
    typeof card.server !== 'string' ||
    !IDENTIFIER.test(card.server) ||
    typeof card.tool !== 'string' ||
    !(card.ordinary === true ? IDENTIFIER.test(card.tool) : tools.has(card.tool)) ||
    typeof card.afterRead !== 'boolean' ||
    !card.arguments ||
    typeof card.arguments !== 'object' ||
    Array.isArray(card.arguments) ||
    (card.ordinary !== undefined && typeof card.ordinary !== 'boolean') ||
    (card.externalRead !== undefined && typeof card.externalRead !== 'boolean') ||
    !displayable(card.arguments) ||
    (card.ordinary !== true &&
      Object.values(card.arguments).some((value) => value === null || typeof value === 'object')) ||
    new TextEncoder().encode(JSON.stringify(card.arguments)).byteLength > 4096
  )
    return

  const { risk, ...rest } = card as CatalogCard

  return { ...rest, ...toolRiskField(risk) }
}

export const catalogDecision = (
  { version, nonce, waitId }: CatalogCard,
  option: CatalogChoice,
) => ({ version, nonce, waitId, option })
