import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'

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
}

export type ImageConnections = {
  list?: (userId: string, api: string) => ImageConnection[]
  changed?: () => void
}
