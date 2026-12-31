import { config } from '@/config'
import { verifyPreviewMcpToken, scopedPathAllowed } from '@/lib/claude-code-preview/mcp-token'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { MODEL_CHECK_WARNING } from '@/mexerica/outside-check/warning'

import { createCatalogCache } from './catalog-cache'
import { dispatchCatalogTool } from './dispatch'
import { createResultCache } from './result-cache'
import { resultWindow } from './result-view'

import type { CatalogBridge } from './bridge'
import type { CatalogHandoff, CatalogTarget } from './handoff'
import type { DiscoveryAudience } from './presentation'
import type { CachedResult } from './result-cache'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { TeamMcpProxyDeps } from '@/lib/mcp/proxy'

type Dispatch = Parameters<typeof dispatchCatalogTool>[2] & {
  readResult?(
    source: CachedResult['source'],
    view: ToolResult,
    warning: boolean,
  ): Promise<ToolResult>
}
export type OwnerBoundTurn = {
  turnId: string
  live(audience: DiscoveryAudience): Promise<boolean>
  revisions(audience: DiscoveryAudience): Promise<ReadonlyMap<string, string>>
  dispatch(
    audience: DiscoveryAudience,
    request: { signal: AbortSignal; authorization: string; live: () => Promise<boolean> },
  ): Dispatch
}
type Open = NonNullable<TeamMcpProxyDeps['discovery']>
type Grant = { audience: DiscoveryAudience; turn: OwnerBoundTurn; expires: number }

const TTL_MS = 60_000
const MAX_GRANTS = 128
const unavailable = () => toolError('This saved result is unavailable for this turn.')
const invalid = () =>
  toolError('This result has no matching list view. Check the path, numeric field and window size.')

export function createRuntimeCatalog(now = Date.now) {
  const grants = new Map<string, Grant>()
  const cache = createCatalogCache(now)
  const results = createResultCache(now)

  const open: Open = async ({ agent, teamId, path, authorization, signal }) => {
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined
    const claims = token && verifyPreviewMcpToken(token, path)

    if (
      !claims ||
      claims.hum !== true ||
      claims.act ||
      claims.lim ||
      !claims.jti ||
      claims.sub !== agent.userId ||
      claims.own !== agent.userId ||
      claims.sid !== agent.sessionId ||
      claims.tid !== teamId ||
      !scopedPathAllowed(path, claims)
    )
      return
    const grant = grants.get(claims.jti)

    if (!grant) return
    const { audience, turn } = grant
    const live = async () =>
      !signal.aborted &&
      grants.get(audience.executionId) === grant &&
      grant.expires > now() &&
      !(await isTokenRevoked(claims)) &&
      (await turn.live(audience))

    if (!(await live())) return
    const dispatchFor = () =>
      turn.dispatch(audience, { signal, authorization: `Bearer ${token}`, live })
    const bridge: CatalogBridge<CatalogTarget> = {
      read: () =>
        cache.readTargets(audience, async () => {
          if (!(await live())) return new Map<string, string>()
          const revisions = await turn.revisions(audience)

          return (await live()) ? revisions : new Map<string, string>()
        }),
      async call(target, args, view) {
        const dispatch = dispatchFor()

        return dispatchCatalogTool(
          target,
          args,
          {
            ...dispatch,
            live: async (input) => ((await live()) ? dispatch.live(input) : undefined),
          },
          view && config.byos.mexericaMcpCatalogResultViews
            ? (result, { policyRevision }) => {
                if (result.structuredContent === undefined) return {}
                const reference = results.put(grant, grant.expires, {
                  source: { target, policyRevision },
                  json: JSON.stringify(result.structuredContent),
                  warning: result.content.some(
                    (block) => block.type === 'text' && block.text === MODEL_CHECK_WARNING,
                  ),
                })

                if (!reference) return {}
                const window = resultWindow(result.structuredContent, view)

                return window
                  ? { view: toolResult({ ...window, resultRef: reference }) }
                  : { reference }
              }
            : undefined,
        )
      },
      async result(reference, view) {
        if (!config.byos.mexericaMcpCatalogResultViews) return unavailable()
        const saved = results.get(reference, grant)

        if (!saved) return unavailable()
        const { source } = saved
        const authorized = (await bridge.read()).some(
          (tool) =>
            tool.serverId === source.target.serverId &&
            tool.connectionRevision === source.target.connectionRevision &&
            tool.tool === source.target.tool &&
            tool.toolVersion === source.target.toolVersion,
        )

        if (!authorized) return unavailable()
        const window = resultWindow(JSON.parse(saved.json) as unknown, view)
        const dispatch = dispatchFor()
        const checked = await dispatch.readResult?.(
          source,
          window ? toolResult({ ...window, resultRef: reference }) : invalid(),
          saved.warning,
        )

        return checked && results.get(reference, grant) === saved && (await live())
          ? checked
          : unavailable()
      },
    }

    return bridge
  }

  function prepare(
    authorization: string,
    path: string,
    turn: OwnerBoundTurn,
  ): CatalogHandoff | undefined {
    const claims = verifyPreviewMcpToken(authorization, path)

    if (
      !claims ||
      claims.hum !== true ||
      claims.act ||
      claims.lim ||
      claims.sub !== claims.own ||
      !claims.jti ||
      !scopedPathAllowed(path, claims)
    )
      return
    const audience = {
      teamId: claims.tid,
      actorId: claims.sub,
      sessionId: claims.sid,
      turnId: turn.turnId,
      executionId: claims.jti,
    }
    const { executionId } = audience

    return {
      register(servers) {
        if (!servers.length) return false
        cache.put(audience, servers)
        grants.set(executionId, { audience, turn, expires: now() + TTL_MS })
        if (grants.size > MAX_GRANTS) {
          const oldest = grants.keys().next()

          if (!oldest.done) grants.delete(oldest.value)
        }

        return true
      },
    }
  }

  return { open, prepare }
}

export const runtimeMcpCatalog = createRuntimeCatalog()
