import {
  CONNECTED_APPS_PATH,
  TOOLS_PATH,
  connectedAppPath,
} from '../../shared/mexerica/connected-apps.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { ConnectedApps } from '../../shared/mexerica/connected-apps.ts'

type Call = typeof callJson<unknown>

export async function listConnectedApps(call: Call = callJson): Promise<ConnectedApps | null> {
  type Tool = {
    id: string
    name: string | null
    host: string | null
    local: boolean
    lastUsedAt: string
  }
  const [apps, legacy] = await Promise.all([
    optionalList<ConnectedApps>(call, CONNECTED_APPS_PATH),
    optionalList<{ connections: Tool[] }>(call, TOOLS_PATH),
  ])

  if (!legacy?.connections.length) return apps

  return {
    ...(apps ?? { address: null, connections: [] }),
    tools: legacy.connections.map((tool) => ({
      legacy: true,
      id: 'legacy:' + tool.id,
      app: tool.name,
      destination: tool.local ? 'localhost' : tool.host,
      lastUsedAt: tool.lastUsedAt,
    })),
  }
}

async function optionalList<T>(call: Call, path: string): Promise<T | null> {
  try {
    return (await call('GET', path, undefined, 15_000)) as T
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return null
    throw error
  }
}

export async function revokeConnectedApp(id: unknown, call: Call = callJson): Promise<void> {
  try {
    await call('DELETE', connectedAppPath(id), undefined, 15_000)
  } catch (error) {
    // Already ended, here or in the browser: what the person asked for is what there is.
    if (!(error instanceof AtlasHttpError && error.status === 404)) throw error
  }
}

export const connectedAppsChannels = {
  'mexerica:connectedApps': () => listConnectedApps(),
  'mexerica:revokeConnectedApp': (_e: unknown, id: unknown) => revokeConnectedApp(id),
}
