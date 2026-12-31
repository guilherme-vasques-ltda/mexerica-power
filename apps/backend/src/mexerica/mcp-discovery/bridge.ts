import { config } from '@/config'
import { fail, handleMcpHttpPayload, toolError, toolResult } from '@/lib/mcp/protocol'
import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { catalogSurface } from './budget'
import { isResultReference, parseResultView } from './result-view'
import { resolveCatalogTool, searchCatalogTools } from './tool-search'

import type { ResultView } from './result-view'
import type { CatalogTool } from './tool-search'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

export const DISCOVERY_ROUTE = 'catalog'
export const DISCOVERY_BODY_LIMIT = 16 * 1024

export type CatalogBridge<T extends CatalogTool = CatalogTool> = {
  read(): Promise<readonly T[]>
  call(target: T, args: Uint8Array, view?: ResultView): Promise<ToolResult>
  result?(reference: string, view: ResultView): Promise<ToolResult>
}

function catalogHandlers<T extends CatalogTool>(bridge: CatalogBridge<T>, resultViews: boolean) {
  const handlers: [string, ToolHandler][] = [
    [
      'mcp_search',
      async ({ query }) => {
        if (query !== undefined && (typeof query !== 'string' || query.length > 256))
          return toolError('Use a search term of at most 256 characters.')

        return toolResult(searchCatalogTools(await bridge.read(), query))
      },
    ],
    [
      'mcp_call',
      async ({ tool, arguments: args, view: rawView, resultRef }) => {
        const view = resultViews ? parseResultView(rawView) : undefined

        if (resultViews && rawView !== undefined && !view)
          return toolError('Use an explicit list path and valid view options.')
        if (resultRef !== undefined) {
          if (!resultViews) return toolError('Local result views are disabled.')
          if (!view || !isResultReference(resultRef) || tool !== undefined || args !== undefined)
            return toolError('Use a result reference and a view without tool arguments.')

          return bridge.result?.(resultRef, view) ?? toolError('This result is unavailable.')
        }
        if (
          typeof tool !== 'string' ||
          tool.length > 194 ||
          (args !== undefined && (!args || typeof args !== 'object' || Array.isArray(args)))
        )
          return toolError('Use a tool name from the catalog and an arguments object.')
        const target = resolveCatalogTool(await bridge.read(), tool)

        return target
          ? bridge.call(target, Buffer.from(JSON.stringify(args ?? {})), view)
          : toolError('This tool is not available or its name is ambiguous. Search again.')
      },
    ],
  ]

  return Object.assign(
    Object.create(null) as Record<string, ToolHandler>,
    Object.fromEntries(handlers),
  )
}

export async function serveCatalogBridge<T extends CatalogTool>(
  raw: Uint8Array,
  bridge: CatalogBridge<T>,
) {
  const input = raw.byteLength <= DISCOVERY_BODY_LIMIT && readUniqueMcpMessages(raw)
  const headers = { 'Cache-Control': 'no-store' }

  if (!input || input.batch)
    return Response.json(fail(null, -32600, 'Invalid catalog request.'), { status: 400, headers })

  const resultViews = config.byos.mexericaMcpCatalogResultViews
  const { status, body } = await handleMcpHttpPayload(
    input.messages[0],
    catalogHandlers(bridge, resultViews),
    catalogSurface(resultViews),
  )

  return body === null
    ? new Response(null, { status, headers })
    : Response.json(body, { status, headers })
}
