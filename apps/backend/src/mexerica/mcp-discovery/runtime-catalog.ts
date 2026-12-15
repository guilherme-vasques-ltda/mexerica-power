import { verifyPreviewMcpToken, scopedPathAllowed } from '@/lib/claude-code-preview/mcp-token'
import { isTokenRevoked } from '@/lib/internal-token/revocation'

import { createCatalogCache } from './catalog-cache'
import { dispatchCatalogTool } from './dispatch'

import type { CatalogBridge } from './bridge'
import type { CatalogHandoff, CatalogTarget } from './handoff'
import type { DiscoveryAudience } from './presentation'
import type { TeamMcpProxyDeps } from '@/lib/mcp/proxy'

type Dispatch = Parameters<typeof dispatchCatalogTool>[2]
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

export function createRuntimeCatalog(now = Date.now) {
  const grants = new Map<string, Grant>()
  const cache = createCatalogCache(now)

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
    const bridge: CatalogBridge<CatalogTarget> = {
      read: () =>
        cache.readTargets(audience, async () => {
          if (!(await live())) return new Map<string, string>()
          const revisions = await turn.revisions(audience)

          return (await live()) ? revisions : new Map<string, string>()
        }),
      async call(target, args) {
        const dispatch = turn.dispatch(audience, { signal, authorization: `Bearer ${token}`, live })

        return dispatchCatalogTool(target, args, {
          ...dispatch,
          live: async (input) => ((await live()) ? dispatch.live(input) : undefined),
        })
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
        cache.put(
          audience,
          servers.map((server) => ({ ...server, selected: true, overflow: true })),
        )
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
