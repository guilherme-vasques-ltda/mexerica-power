import { isIP } from 'node:net'

import { z } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { privateHostReason } from '@/lib/net/safe-outbound'

import { activeComposioAccount } from './composio-connections'
import {
  configuredPersonalKeyId,
  redactPersonalKeyError,
  requirePersonalKeyMasking,
} from './composio-personal-key'

import type { ComposioConnection, Request } from './composio-connections'

const query = (max: number) => z.string().trim().min(1).max(max)
const braveArguments = z.strictObject({
  query: query(600).refine((value) => value.split(/\s+/u).length <= 75),
  count: z.number().int().min(1).max(10).optional(),
  offset: z.number().int().min(0).max(3).optional(),
})

export const braveToolSlug = 'BRAVE_SEARCH_SEARCH_WEB_GET'
export const braveInputSchema = zodToJsonSchema(braveArguments)
export const isMcpOnlyCatalogToolkit = (toolkit: string) =>
  ['context7', 'context7_mcp', 'firecrawl', 'firecrawl_mcp'].includes(toolkit)

export function braveQueryAction(slug: string, args: Record<string, unknown>) {
  const parsed = braveArguments.safeParse(args)

  if (slug !== braveToolSlug || !parsed.success) {
    throw new AppError(403, 'connection_policy_denied', 'Only the configured web search is allowed')
  }

  return {
    slug,
    version: '00000000_00',
    arguments: {
      query: parsed.data.query,
      count: parsed.data.count ?? 5,
      offset: parsed.data.offset ?? 0,
    },
  }
}

const braveWebResult = z.object({
  title: z.string().min(1).max(300),
  url: z
    .string()
    .max(2_048)
    .refine((raw) => {
      const url = URL.parse(raw)

      return !!url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    }),
  description: z.string().max(1_000).optional(),
})
const braveWebResponse = z.object({
  web: z.object({ results: z.array(z.unknown()) }),
})

export function projectBraveWebResult(data: unknown) {
  if (typeof data === 'string') {
    if (data.length > 256 * 1024) return null
    try {
      data = JSON.parse(data) as unknown
    } catch {
      return null
    }
  }
  const envelope = braveWebResponse.safeParse(data)

  if (!envelope.success) return null

  return {
    results: envelope.data.web.results.slice(0, 10).flatMap((item) => {
      const result = braveWebResult.safeParse(item)

      return result.success ? [result.data] : []
    }),
  }
}

export function canDispatchBrave(connection: ComposioConnection, enabled: boolean) {
  const prepared = configuredPersonalKeyId(
    config.byos.mexericaComposioPersonalKeyConfigs,
    'brave_search',
  )

  return (
    enabled &&
    connection.toolkit === 'brave_search' &&
    prepared !== undefined &&
    prepared === connection.authConfigId
  )
}

export async function verifyBraveAccount(request: Request, connection: ComposioConnection) {
  await requirePersonalKeyMasking(request)

  return activeComposioAccount(request, connection).catch((error: unknown) => {
    throw redactPersonalKeyError(error)
  })
}

function publicPage(raw: string) {
  if (!/^https:\/\/[^/?#]/u.test(raw) || /[\\\s]/u.test(raw)) return false
  const url = URL.parse(raw)

  return Boolean(
    url &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.hash &&
    !url.hostname.endsWith('.') &&
    url.hostname.includes('.') &&
    !isIP(url.hostname) &&
    !/\.(?:internal|test|invalid|example|onion)$/iu.test(url.hostname) &&
    !privateHostReason(url),
  )
}

export const mcpQueryTools = {
  context7: {
    'resolve-library-id': z.strictObject({ libraryName: query(120), query: query(1_000) }),
    'query-docs': z.strictObject({
      libraryId: z
        .string()
        .max(180)
        .regex(/^\/[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w./-]*$/u)
        .refine((value) => !value.split('/').some((part) => part === '.' || part === '..')),
      query: query(1_000),
    }),
  },
  firecrawl: {
    firecrawl_search: z.strictObject({
      query: query(500),
      limit: z.number().int().min(1).max(5),
    }),
    firecrawl_scrape: z.strictObject({
      url: z.string().max(2_048).refine(publicPage),
      formats: z.tuple([z.literal('markdown')]),
    }),
  },
  mintlify_search: { search_mintlify: z.strictObject({ query: query(500) }) },
} as const

export type McpQueryProfile = keyof typeof mcpQueryTools

export function parseMcpQueryArgs(profile: McpQueryProfile, name: string, args: unknown) {
  const tools = mcpQueryTools[profile] as Record<string, z.ZodType>
  const result = Object.hasOwn(tools, name) ? tools[name]?.safeParse(args) : undefined

  return result?.success ? (result.data as Record<string, unknown>) : null
}

export const isMcpQueryRead = (profile: McpQueryProfile, name: string, args: unknown) =>
  parseMcpQueryArgs(profile, name, args) !== null
