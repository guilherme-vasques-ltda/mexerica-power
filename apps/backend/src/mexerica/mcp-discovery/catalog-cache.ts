import { audienceKey } from './presentation'

import type { DiscoveryAudience } from './presentation'
import type { CatalogTool } from './tool-search'
import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'

type CachedTool = CatalogTool & { toolVersion?: string; risk?: ToolRisk }
type CatalogServer = { id: string; revision: string; tools: readonly CachedTool[] }
type Candidate = CatalogServer & { selected: boolean; overflow: boolean }
type Snapshot = { servers: readonly CatalogServer[]; expiresAt: number }

const TTL_MS = 60_000
const MAX_SNAPSHOTS = 128

const copyTool = ({
  server,
  tool,
  description,
  args,
  toolVersion,
  risk,
}: CachedTool): CachedTool => ({
  server,
  tool,
  description,
  args: [...args],
  ...(toolVersion ? { toolVersion } : {}),
  ...(risk ? { risk } : {}),
})

export function createCatalogCache(now = Date.now) {
  const entries = new Map<string, Snapshot>()

  async function current(
    audience: DiscoveryAudience,
    liveAuthorizedRevisions: () => Promise<ReadonlyMap<string, string>>,
  ) {
    const key = audienceKey(audience)
    const snapshot = entries.get(key)

    if (!snapshot) return []
    if (snapshot.expiresAt <= now()) {
      entries.delete(key)

      return []
    }
    const live = await liveAuthorizedRevisions()

    if (entries.get(key) !== snapshot || snapshot.expiresAt <= now()) return []

    return snapshot.servers.filter(({ id, revision }) => live.get(id) === revision)
  }

  return {
    put(audience: DiscoveryAudience, candidates: readonly Candidate[]) {
      const key = audienceKey(audience)
      const servers = candidates
        .filter(({ selected, overflow }) => selected && overflow)
        .map(({ id, revision, tools }) => ({ id, revision, tools: tools.map(copyTool) }))

      entries.delete(key)
      if (!servers.length) return
      entries.set(key, { servers, expiresAt: now() + TTL_MS })
      if (entries.size > MAX_SNAPSHOTS) {
        const oldest = entries.keys().next()

        if (!oldest.done) entries.delete(oldest.value)
      }
    },
    async read(
      audience: DiscoveryAudience,
      liveAuthorizedRevisions: () => Promise<ReadonlyMap<string, string>>,
    ) {
      return (await current(audience, liveAuthorizedRevisions)).flatMap(({ tools }) =>
        tools.map(copyTool),
      )
    },
    async readTargets(
      audience: DiscoveryAudience,
      liveAuthorizedRevisions: () => Promise<ReadonlyMap<string, string>>,
    ) {
      const servers = await current(audience, liveAuthorizedRevisions)

      return servers.flatMap(({ id, revision, tools }) =>
        tools.flatMap((tool) =>
          tool.toolVersion
            ? [
                {
                  ...copyTool(tool),
                  serverId: id,
                  connectionRevision: revision,
                  toolVersion: tool.toolVersion,
                },
              ]
            : [],
        ),
      )
    },
  }
}
