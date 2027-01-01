import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'
import type { createGoogleAccess, GoogleAccessContext } from './google-access.ts'

type GoogleAuthority = ReturnType<ReturnType<typeof createGoogleAccess>['authority']>

/** Private to the Desktop host. Only display metadata goes to the image picker. */
export type ImageConnection = {
  revision: string
  engineInstanceId?: string
  sourceInstanceId?: string
  name: string
  type: CompatibleProtocol
  models: string[]
  baseUrl: string
  readKey: () => Promise<string | null>
  /** What its owner declared to Google for a team, when the connection itself keeps it. */
  googleAuthority?: (context: GoogleAccessContext) => GoogleAuthority
}

export type ImageConnections = {
  list?: (userId: string, api: string) => ImageConnection[]
  changed?: () => void
}
