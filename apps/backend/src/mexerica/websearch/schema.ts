import { z } from 'zod'

import type { OutsideSignal } from '@/mexerica/outside-signals/detect'

export const RECIPE_KINDS = ['search', 'fetch', 'social'] as const
export const RECIPE_TIERS = ['free', 'paid'] as const
export const SOCIAL_PLATFORMS = ['x', 'reddit', 'hn'] as const
export const SEARCH_RANGES = ['day', 'week', 'month', 'year'] as const
export const SECRET_PROVIDERS = ['brave', 'tavily'] as const

export type RecipeKind = (typeof RECIPE_KINDS)[number]
export type RecipeTier = (typeof RECIPE_TIERS)[number]
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]
export type SearchRange = (typeof SEARCH_RANGES)[number]
export type SecretProvider = (typeof SECRET_PROVIDERS)[number]

const UNSAFE_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])
const DOT_PATH_RE = /^\w+(?:\.\w+)*$/
const RECIPE_NAME_RE = /^[a-z0-9-]+$/

export const DotPathSchema = z
  .string()
  .regex(DOT_PATH_RE, 'dot-path must contain only alphanumeric/underscore segments')
  .refine(
    (value) => value.split('.').every((segment) => !UNSAFE_PATH_SEGMENTS.has(segment)),
    'dot-path must not reference prototype properties',
  )

export const SecretRefSchema = z
  .object({
    provider: z.enum(SECRET_PROVIDERS),
    required: z.boolean(),
  })
  .strict()

export const PricingSchema = z
  .object({
    perCallUsd: z.number().min(0).max(1),
    perItemUsd: z.number().min(0).max(1),
    chargeOnError: z.boolean().default(false),
  })
  .strict()

export const ItemMapSchema = z
  .object({
    title: DotPathSchema,
    url: DotPathSchema,
    snippet: DotPathSchema,
    date: DotPathSchema.optional(),
    author: DotPathSchema.optional(),
    likes: DotPathSchema.optional(),
    comments: DotPathSchema.optional(),
    fallbackUrlTemplate: z.string().min(1).max(300).optional(),
  })
  .strict()

const HttpOverrideSchema = z
  .object({
    url: z.string().min(1).optional(),
    params: z.record(z.string(), z.string()).optional(),
    json: z.record(z.string(), z.unknown()).optional(),
    form: z.record(z.string(), z.string()).optional(),
  })
  .strict()

const BaseRecipeFields = {
  name: z.string().regex(RECIPE_NAME_RE, 'recipe name must match ^[a-z0-9-]+$'),
  kind: z.enum(RECIPE_KINDS),
  tier: z.enum(RECIPE_TIERS),
  priority: z.number().int().min(0).max(1000),
  enabledByDefault: z.boolean(),
  platform: z.enum(SOCIAL_PLATFORMS).optional(),
  platforms: z.array(z.enum(SOCIAL_PLATFORMS)).min(1).optional(),
  hosts: z.array(z.string().min(1)).optional(),
  secretRef: SecretRefSchema.optional(),
  pricing: PricingSchema,
}

export const HttpRecipeSchema = z
  .object({
    ...BaseRecipeFields,
    transport: z.literal('http'),
    method: z.enum(['GET', 'POST']),
    url: z.string().min(1),
    headers: z.record(z.string(), z.string()).optional(),
    params: z.record(z.string(), z.string()).optional(),
    json: z.record(z.string(), z.unknown()).optional(),
    form: z.record(z.string(), z.string()).optional(),
    recent: HttpOverrideSchema.optional(),
    ranges: z
      .object({
        day: z.string().optional(),
        week: z.string().optional(),
        month: z.string().optional(),
        year: z.string().optional(),
      })
      .strict()
      .optional(),
    parser: z.enum(['json', 'duckduckgo-html', 'direct-html']),
    resultsPath: z.union([DotPathSchema, z.array(DotPathSchema).min(1)]).optional(),
    itemMap: ItemMapSchema.optional(),
  })
  .strict()

export const McpHttpRecipeSchema = z
  .object({
    ...BaseRecipeFields,
    transport: z.literal('mcp-http'),
    endpoint: z.string().url(),
    toolName: z.string().min(1),
    args: z.record(z.string(), z.unknown()),
    recentArgs: z.record(z.string(), z.unknown()).optional(),
    parser: z.literal('exa-text'),
  })
  .strict()

function validateRecipeInvariants(
  recipe: z.infer<typeof HttpRecipeSchema> | z.infer<typeof McpHttpRecipeSchema>,
  ctx: z.RefinementCtx,
) {
  if (
    recipe.tier === 'free' &&
    (recipe.pricing.perCallUsd !== 0 || recipe.pricing.perItemUsd !== 0)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `free recipe "${recipe.name}" must have zero pricing`,
      path: ['pricing'],
    })
  }

  if (recipe.transport === 'mcp-http' && !recipe.endpoint.startsWith('https://')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `mcp-http recipe "${recipe.name}" endpoint must use https://`,
      path: ['endpoint'],
    })
  }

  if (recipe.transport === 'http' && recipe.parser === 'json') {
    if (!recipe.resultsPath || !recipe.itemMap) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `json recipe "${recipe.name}" requires resultsPath and itemMap`,
        path: ['itemMap'],
      })
    }
  }
}

export const WebSearchRecipeSchema = z
  .discriminatedUnion('transport', [HttpRecipeSchema, McpHttpRecipeSchema])
  .superRefine(validateRecipeInvariants)

export const RecipeCatalogSchema = z
  .object({
    version: z.literal(1),
    recipes: z.array(WebSearchRecipeSchema).min(1),
  })
  .strict()

export type HttpRecipe = z.infer<typeof HttpRecipeSchema>
export type McpHttpRecipe = z.infer<typeof McpHttpRecipeSchema>
export type WebSearchRecipe = z.infer<typeof WebSearchRecipeSchema>
export type RecipeCatalog = z.infer<typeof RecipeCatalogSchema>
export type ItemMap = z.infer<typeof ItemMapSchema>

export type WebSearchItem = {
  title: string
  url: string
  snippet: string
  domain: string
  date?: string
  author?: string
  likes?: number
  comments?: number
}

export type WebFetchPage = {
  url: string
  finalUrl: string
  title: string
  text: string
  contentType: string
  truncated: boolean
}

export type ChainAttempt = {
  recipe: string
  tier: RecipeTier
  ok: boolean
  status?: number
  reason?: string
  durationMs: number
  costUsd: number
}

export type WebSearchResponse = {
  query: string
  provider: string
  tier: RecipeTier
  items: WebSearchItem[]
  attempts: ChainAttempt[]
  costUsd: number
  injectionSignalsDetected: boolean
  /** Why, in a closed list; absent when there is nothing to say. The app shows it to the person. */
  outsideSignals?: OutsideSignal[]
  note: string
}

export type WebFetchResponse = {
  page: WebFetchPage
  provider: string
  tier: RecipeTier
  attempts: ChainAttempt[]
  costUsd: number
  injectionSignalsDetected: boolean
  /** Why, in a closed list; absent when there is nothing to say. The app shows it to the person. */
  outsideSignals?: OutsideSignal[]
  note: string
}
