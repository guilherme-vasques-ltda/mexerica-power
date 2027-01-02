import type { selectionCatalog } from './catalog.ts'
import type { LocalRuntimeTunnelStatus } from '../../local-runtime/tunnel-protocol.ts'

export function engineAnnouncement(
  status: LocalRuntimeTunnelStatus,
  catalog?: ReturnType<typeof selectionCatalog>,
) {
  const external = { engineOrigin: 'external' as const }
  const { pi, opencode } = status.agents

  return {
    ...status,
    ...catalog?.status(),
    agents: {
      ...status.agents,
      ...(pi ? { pi: { ...pi, ...external } } : {}),
      ...(opencode ? { opencode: { ...opencode, ...external } } : {}),
    },
    ...(status.instances
      ? {
          instances: status.instances.map((row) =>
            row.provider === 'pi' || row.provider === 'opencode' ? { ...row, ...external } : row,
          ),
        }
      : {}),
  }
}

export async function refreshBorrowed(
  catalog: ReturnType<typeof selectionCatalog> | undefined,
  instanceId: unknown,
) {
  if (
    !catalog ||
    typeof instanceId !== 'string' ||
    !catalog
      .current()
      ?.profiles.some(
        (row) => (!row.primary || row.imported) && row.sourceInstanceId === instanceId,
      )
  )
    return

  await catalog.refresh().catch(() => {})
}
