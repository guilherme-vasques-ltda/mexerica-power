import { mapSaveRequest } from '../../src/architecture/mapProtocol.ts'

import { call } from './client'

import type { MapList, MapPatch } from '../../src/architecture/schema.ts'

export async function archListDiagrams(teamId: string): Promise<MapList> {
  const data = await call<Partial<MapList>>('GET', `/teams/${teamId}/architecture-diagrams`)

  return { diagrams: data.diagrams ?? [], capabilities: data.capabilities }
}

export async function archGetDiagram(teamId: string, diagramId: string): Promise<unknown> {
  return call('GET', `/teams/${teamId}/architecture-diagrams/${diagramId}`)
}

export async function archStamp(teamId: string, id: string) {
  return call('GET', `/teams/${teamId}/architecture-diagrams/${id}/stamp`)
}

export async function archCreateDiagram(
  teamId: string,
  name: string,
  contents?: object,
): Promise<unknown> {
  return call(
    'POST',
    `/teams/${teamId}/architecture-diagrams`,
    { ...contents, name },
    { retry: false },
  )
}

export async function archSaveDiagram(
  teamId: string,
  diagramId: string,
  patch: MapPatch,
): Promise<unknown> {
  const [method, path, body] = mapSaveRequest(teamId, diagramId, patch)

  return call(method, path, body, { retry: false })
}

export async function archDeleteDiagram(teamId: string, diagramId: string): Promise<void> {
  await call('DELETE', `/teams/${teamId}/architecture-diagrams/${diagramId}`)
}
