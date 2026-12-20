export { createInMemoryWebSearchBudget, sharedWebSearchBudget } from './budget'
export { loadRecipeCatalog, selectRecipes } from './catalog'
export { createWebSearchEngine, WebSearchError } from './engine'
export {
  parseDirectHtml,
  parseDuckDuckGoHtml,
  parseExaMcpResult,
  parseJsonRecipeItems,
} from './parsers'
export { domainMatchesRule, evaluateDomainPolicy, normalizeDomain, safeWebFetch } from './policy'
export {
  MAX_AUTHOR_CHARS,
  MAX_PAGE_TEXT_CHARS,
  MAX_RESULTS,
  MAX_SNIPPET_CHARS,
  MAX_TITLE_CHARS,
  sanitizeFetchedPage,
  sanitizeSearchItems,
  sanitizeWebText,
  WEB_OUTSIDE_WARNING,
} from './sanitize'
export {
  DotPathSchema,
  HttpRecipeSchema,
  ItemMapSchema,
  McpHttpRecipeSchema,
  PricingSchema,
  RECIPE_KINDS,
  RECIPE_TIERS,
  RecipeCatalogSchema,
  SEARCH_RANGES,
  SECRET_PROVIDERS,
  SecretRefSchema,
  SOCIAL_PLATFORMS,
  WebSearchRecipeSchema,
} from './schema'
export {
  buildTemplateVars,
  readSafeDotPath,
  renderJsonValue,
  renderString,
  renderStringRecord,
} from './template'
export { webSearchToolModule } from './tools'

export type {
  BudgetReservation,
  BudgetReservationRequest,
  BudgetReserveResult,
  WebSearchBudgetLedger,
  WebSearchBudgetScope,
} from './budget'
export type { LoadCatalogOptions, RecipeOverride, SelectRecipesOptions } from './catalog'
export type {
  ExecutionScope,
  ResolvedSecret,
  SecretResolver,
  WebSearchEngine,
  WebSearchEngineDeps,
  WebSearchMeterFn,
} from './engine'
export type { ParseResult, RawSearchItem } from './parsers'
export type {
  DomainCheckResult,
  DomainPolicy,
  ResolveTargetFn,
  SafeFetchDeps,
  SafeFetchFn,
  SafeFetchInit,
  SafeFetchResult,
} from './policy'
export type {
  ChainAttempt,
  HttpRecipe,
  ItemMap,
  McpHttpRecipe,
  RecipeCatalog,
  RecipeKind,
  RecipeTier,
  SearchRange,
  SecretProvider,
  SocialPlatform,
  WebFetchPage,
  WebFetchResponse,
  WebSearchItem,
  WebSearchRecipe,
  WebSearchResponse,
} from './schema'
export type { BuildTemplateVarsInput, TemplateVars } from './template'
export type { WebSearchToolDeps } from './tools'
