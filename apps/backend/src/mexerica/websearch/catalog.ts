import { readFileSync } from 'node:fs'

import { parse } from 'yaml'

import { RecipeCatalogSchema, WebSearchRecipeSchema } from './schema'

import type { RecipeCatalog, RecipeKind, SocialPlatform, WebSearchRecipe } from './schema'

export type RecipeOverride = {
  kind: RecipeKind
  name: string
  patch: Partial<Omit<WebSearchRecipe, 'kind' | 'name' | 'transport'>>
}

export type LoadCatalogOptions = {
  yamlText?: string
  overrides?: readonly RecipeOverride[]
}

export type SelectRecipesOptions = {
  kind: RecipeKind
  platform?: SocialPlatform
  enabledRecipes?: readonly string[]
  paidFallback?: boolean
  freeFirst?: boolean
}

function defaultRecipesYaml(): string {
  return readFileSync(new URL('./recipes.yaml', import.meta.url), 'utf8')
}

function mergeOverrides(
  recipes: readonly WebSearchRecipe[],
  overrides: readonly RecipeOverride[],
): WebSearchRecipe[] {
  if (overrides.length === 0) return [...recipes]
  const overrideMap = new Map(
    overrides.map((entry) => [`${entry.kind}:${entry.name}`, entry.patch]),
  )

  return recipes.map((recipe) => {
    const patch = overrideMap.get(`${recipe.kind}:${recipe.name}`)

    if (!patch) return recipe

    return WebSearchRecipeSchema.parse({ ...recipe, ...patch })
  })
}

/**
 * Loads and validates the declarative YAML recipe catalog. Rejects malformed YAML,
 * schema violations, or duplicate `(kind, name)` definitions at load time.
 */
export function loadRecipeCatalog(options: LoadCatalogOptions = {}): RecipeCatalog {
  const rawYaml = options.yamlText ?? defaultRecipesYaml()
  const parsed: unknown = parse(rawYaml)
  const validated = RecipeCatalogSchema.parse(parsed)
  const seen = new Set<string>()

  for (const recipe of validated.recipes) {
    const key = `${recipe.kind}:${recipe.name}`

    if (seen.has(key)) {
      throw new Error(`Duplicate websearch recipe "${recipe.name}" for kind "${recipe.kind}"`)
    }
    seen.add(key)
  }

  return {
    version: validated.version,
    recipes: mergeOverrides(validated.recipes, options.overrides ?? []),
  }
}

function matchesPlatform(recipe: WebSearchRecipe, platform?: SocialPlatform): boolean {
  if (!platform) return true
  if (recipe.platform) return recipe.platform === platform
  if (recipe.platforms) return recipe.platforms.includes(platform)

  return false
}

/**
 * Selects eligible recipes for a tool operation, keeping free recipes ahead of paid ones
 * unless `freeFirst` is explicitly disabled.
 */
export function selectRecipes(
  catalog: RecipeCatalog,
  options: SelectRecipesOptions,
): WebSearchRecipe[] {
  const enabledList = options.enabledRecipes ?? []
  const enabledSet = enabledList.length > 0 ? new Set(enabledList) : null
  const orderIndex = new Map(enabledList.map((name, idx) => [name, idx]))
  const freeFirst = options.freeFirst ?? true

  const filtered = catalog.recipes.filter((recipe) => {
    if (recipe.kind !== options.kind) return false
    if (options.kind === 'social' && !matchesPlatform(recipe, options.platform)) return false
    if (recipe.tier === 'paid' && !options.paidFallback) return false
    if (enabledSet) return enabledSet.has(recipe.name)

    return recipe.enabledByDefault
  })

  return filtered.toSorted((a, b) => {
    if (freeFirst && a.tier !== b.tier) {
      return a.tier === 'free' ? -1 : 1
    }

    if (enabledSet) {
      const idxA = orderIndex.get(a.name) ?? Number.MAX_SAFE_INTEGER
      const idxB = orderIndex.get(b.name) ?? Number.MAX_SAFE_INTEGER

      if (idxA !== idxB) return idxA - idxB
    }

    if (a.priority !== b.priority) return a.priority - b.priority

    return a.name.localeCompare(b.name)
  })
}
