import { CONNECTED_APPS_PATH, connectedAppPath } from '../../shared/mexerica/connected-apps.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { ConnectedApps } from '../../shared/mexerica/connected-apps.ts'

type Call = typeof callJson<unknown>

export async function listConnectedApps(call: Call = callJson): Promise<ConnectedApps | null> {
  try {
    return (await call('GET', CONNECTED_APPS_PATH, undefined, 15_000)) as ConnectedApps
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
