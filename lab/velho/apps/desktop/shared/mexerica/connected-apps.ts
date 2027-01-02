/** One app a person let read the name and state of some of their Bots (MEP-1600). */
export type ConnectedApp = {
  legacy?: false
  id: string
  /** What the app calls itself, or null when it gave no name. */
  app: string | null
  /** The host its access goes to, or null for an app on the person's own computer. */
  destination: string | null
  team: string
  bots: string[]
  grantedAt: string
  expiresAt: string
  lastReadAt: string | null
}

export type LegacyTool = {
  legacy: true
  id: string
  app: string | null
  destination: string | null
  lastUsedAt: string
}

export type ConnectedApps = {
  tools?: LegacyTool[]
  /** What to paste in the other app, or null while the server accepts no new connection. */
  address: string | null
  connections: ConnectedApp[]
}

export type ConnectedAppsWindowApi = {
  /** Null when this server has no such feature: an older one, or one that is not the official one. */
  mexericaConnectedApps(): Promise<ConnectedApps | null>
  mexericaRevokeConnectedApp(id: string): Promise<void>
}

export const CONNECTED_APPS_PATH = '/mexerica/oauth/connections'

export const TOOLS_PATH = '/auth/mcp-connections'

const CONNECTION_ID = /^[\w-]{1,64}$/u

export function connectedAppPath(id: unknown): string {
  if (typeof id === 'string' && /^legacy:mcp_[\w-]{1,60}$/u.test(id))
    return TOOLS_PATH + '/' + id.slice(7)
  if (typeof id !== 'string' || !CONNECTION_ID.test(id)) throw new Error('Invalid connection id')

  return `${CONNECTED_APPS_PATH}/${id}`
}

/** Shown while there is something to connect to or something to end. */
export const connectedAppsOffered = (apps: ConnectedApps | null | undefined) =>
  Boolean(apps && (apps.address || apps.connections.length > 0 || apps.tools?.length))
