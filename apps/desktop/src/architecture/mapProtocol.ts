import { isRouteNotFound, parseAtlasError } from '../api/errors.ts'

import { mapEdits } from './mapEdits.ts'

import type { Diagram, MapCapabilities, MapPatch } from './schema.ts'

export function mapWriteMode({ capabilities }: { capabilities?: MapCapabilities }) {
  if (capabilities?.mapOps === true) return 'ops'
  if (capabilities?.conditionalPut === true) return 'put'

  return 'read-only'
}

export function mapPatch(base: Diagram, draft: Diagram): MapPatch | null {
  const mode = mapWriteMode(base)

  if (mode === 'read-only') return null
  const ops = mapEdits(base, draft)

  if (!ops.length) return null
  const { updatedAt } = base

  if (mode === 'ops') return { updatedAt, ops }

  return { updatedAt, name: draft.name, nodes: draft.nodes, views: draft.views }
}

export function mapSaveRequest(teamId: string, diagramId: string, patch: MapPatch | null) {
  if (typeof patch?.updatedAt !== 'string' || !Number.isFinite(Date.parse(patch.updatedAt))) {
    throw new TypeError('A map write requires a revision')
  }
  const path = `/teams/${teamId}/architecture-diagrams/${diagramId}`

  return 'ops' in patch
    ? (['POST', `${path}/ops`, patch] as const)
    : (['PUT', path, patch] as const)
}

export async function readMapUpdate(
  base: Diagram,
  api: {
    archGetDiagram: (teamId: string, id: string) => Promise<Diagram>
    archStamp: (teamId: string, id: string) => Promise<{ updatedAt: string }>
  },
) {
  const mode = mapWriteMode(base)

  if (mode === 'ops') {
    const stamp = await api.archStamp(base.teamId, base.id).catch((error: unknown) => {
      if (!isRouteNotFound(parseAtlasError(error))) throw error

      return null
    })

    if (stamp?.updatedAt === base.updatedAt) return null
  }
  const remote = await api.archGetDiagram(base.teamId, base.id)

  return remote.updatedAt !== base.updatedAt || mapWriteMode(remote) !== mode ? remote : null
}
