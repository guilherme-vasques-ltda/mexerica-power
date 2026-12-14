import { call } from './client'

export async function archListDiagrams(teamId: string): Promise<unknown> {
  const data = await call<{ diagrams: unknown[] }>('GET', `/teams/${teamId}/architecture-diagrams`)

  return data.diagrams ?? []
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
  patch: unknown,
): Promise<unknown> {
  return call('POST', `/teams/${teamId}/architecture-diagrams/${diagramId}/ops`, patch, {
    retry: false,
  })
}

export async function archDeleteDiagram(teamId: string, diagramId: string): Promise<void> {
  await call('DELETE', `/teams/${teamId}/architecture-diagrams/${diagramId}`)
}
