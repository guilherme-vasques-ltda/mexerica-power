import { randomUUID } from 'node:crypto'

import { safeWebFetch } from './policy'
import { buildTemplateVars, renderJsonValue, renderString, renderStringRecord } from './template'

import type { DomainPolicy, ResolveTargetFn, SafeFetchFn, SafeFetchResult } from './policy'
import type { HttpRecipe, McpHttpRecipe, SocialPlatform, WebSearchRecipe } from './schema'
import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'

export type RecipeExecVars = {
  query?: string
  count?: number
  days?: number
  url?: string
  apiKey?: string
  platform?: SocialPlatform
  nowMs: number
}

export type TransportRequest = {
  recipe: WebSearchRecipe
  varsInput: RecipeExecVars
  settings: MexericaWebsearchSettings
  policy: DomainPolicy
  enforceAllowlist: boolean
  deps: { fetchFn?: SafeFetchFn; resolveTarget?: ResolveTargetFn }
}

function buildSearchUrl(base: string, params: Record<string, string>): string {
  if (Object.keys(params).length === 0) return base
  const parsed = new URL(base)

  for (const [k, v] of Object.entries(params)) parsed.searchParams.set(k, v)

  return parsed.toString()
}

function buildHttpBody(
  recipe: HttpRecipe,
  useRecent: boolean,
  headers: Record<string, string>,
  vars: ReturnType<typeof buildTemplateVars>,
): string | undefined {
  if (recipe.method !== 'POST') return undefined
  const jsonPayload = useRecent && recipe.recent?.json ? recipe.recent.json : recipe.json
  const formPayload = useRecent && recipe.recent?.form ? recipe.recent.form : recipe.form

  if (jsonPayload) {
    headers['Content-Type'] ??= 'application/json'

    return JSON.stringify(renderJsonValue(jsonPayload, vars))
  }
  if (formPayload) {
    headers['Content-Type'] ??= 'application/x-www-form-urlencoded'

    return new URLSearchParams(renderStringRecord(formPayload, vars)).toString()
  }

  return undefined
}

async function executeHttpRecipe(
  recipe: HttpRecipe,
  req: Omit<TransportRequest, 'recipe'>,
): Promise<SafeFetchResult> {
  const vars = buildTemplateVars({ ...req.varsInput, ranges: recipe.ranges })
  const useRecent = req.varsInput.days !== undefined && recipe.recent !== undefined
  const rawUrl = renderString(
    useRecent && recipe.recent?.url ? recipe.recent.url : recipe.url,
    vars,
  )
  const headers = renderStringRecord(recipe.headers, vars)
  const params = renderStringRecord(
    useRecent && recipe.recent?.params ? recipe.recent.params : recipe.params,
    vars,
  )
  const body = buildHttpBody(recipe, useRecent, headers, vars)

  return safeWebFetch(
    buildSearchUrl(rawUrl, params),
    {
      method: recipe.method,
      headers,
      body,
      timeoutMs: req.settings.timeoutMs,
      maxResponseBytes: req.settings.maxResponseBytes,
      ...(recipe.secretRef ? { maxRedirects: 0, blockCrossOriginRedirects: true } : {}),
      policy: req.policy,
      enforceAllowlist: req.enforceAllowlist,
      overflowBehavior: recipe.parser === 'direct-html' ? 'truncate' : 'abort',
    },
    req.deps,
  )
}

async function executeMcpRecipe(
  recipe: McpHttpRecipe,
  req: Omit<TransportRequest, 'recipe'>,
): Promise<SafeFetchResult> {
  const vars = buildTemplateVars(req.varsInput)
  const rawArgs =
    req.varsInput.days !== undefined && recipe.recentArgs ? recipe.recentArgs : recipe.args
  const rpcBody = JSON.stringify({
    jsonrpc: '2.0',
    id: randomUUID(),
    method: 'tools/call',
    params: {
      name: recipe.toolName,
      arguments: renderJsonValue(rawArgs, vars),
    },
  })

  return safeWebFetch(
    recipe.endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: rpcBody,
      timeoutMs: req.settings.timeoutMs,
      maxResponseBytes: req.settings.maxResponseBytes,
      ...(recipe.secretRef ? { maxRedirects: 0, blockCrossOriginRedirects: true } : {}),
      policy: req.policy,
      enforceAllowlist: false,
      overflowBehavior: 'abort',
    },
    req.deps,
  )
}

/** Dispatches either an HTTP or MCP-over-HTTP recipe over `safeWebFetch`. */
export async function executeRecipeTransport(req: TransportRequest): Promise<SafeFetchResult> {
  if (req.recipe.transport === 'mcp-http') {
    return executeMcpRecipe(req.recipe, req)
  }

  return executeHttpRecipe(req.recipe, req)
}
