import { mapSaveRequest } from '../../src/architecture/mapProtocol.ts'

import { call } from './client.ts'
import { requirePathId } from './request-path.ts'

import type { MapList, MapPatch } from '../../src/architecture/schema.ts'

export async function archListDiagrams(teamId: string): Promise<MapList> {
  const data = await call<Partial<MapList>>(
    'GET',
    `/teams/${requirePathId(teamId, 'teamId')}/architecture-diagrams`,
  )

  return { diagrams: data.diagrams ?? [], capabilities: data.capabilities }
}

export async function archGetDiagram(teamId: string, diagramId: string): Promise<unknown> {
  return call(
    'GET',
    `/teams/${requirePathId(teamId, 'teamId')}/architecture-diagrams/${requirePathId(diagramId, 'diagramId')}`,
  )
}

export async function archStamp(teamId: string, id: string) {
  return call(
    'GET',
    `/teams/${requirePathId(teamId, 'teamId')}/architecture-diagrams/${requirePathId(id, 'diagramId')}/stamp`,
  )
}

export async function archCreateDiagram(
  teamId: string,
  name: string,
  contents?: object,
): Promise<unknown> {
  return call(
    'POST',
    `/teams/${requirePathId(teamId, 'teamId')}/architecture-diagrams`,
    { ...contents, name },
    { retry: false },
  )
}

export async function archSaveDiagram(
  teamId: string,
  diagramId: string,
  patch: MapPatch,
): Promise<unknown> {
  requirePathId(teamId, 'teamId')
  requirePathId(diagramId, 'diagramId')
  const [method, path, body] = mapSaveRequest(teamId, diagramId, patch)

  return call(method, path, body, { retry: false })
}

export async function archDeleteDiagram(teamId: string, diagramId: string): Promise<void> {
  await call(
    'DELETE',
    `/teams/${requirePathId(teamId, 'teamId')}/architecture-diagrams/${requirePathId(diagramId, 'diagramId')}`,
  )
}
