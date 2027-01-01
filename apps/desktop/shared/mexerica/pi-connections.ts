import type { ConnectAiProvider } from '../../src/mexerica/connect-ai/catalog'
import type { EngineSetup } from '../../src/mexerica/engine/contract'

/** One card as the form sends it, its key included. */
export type PiSetup = EngineSetup

/** A connection by key that this computer's own agent uses; its key is never part of it. */
export type PiConnectionRow = {
  id: string
  name: string
  card: ConnectAiProvider['id'] | 'other'
  host: string
  models: number
  ready: boolean
}

export type PiConnections = {
  /** Where new connections by key go; null while this computer has no such agent. */
  runtimeId: string | null
  connections: PiConnectionRow[]
}

export type PiConnectionsApi = {
  piConnections?(): Promise<PiConnections>
  piConnect?(setup: EngineSetup): Promise<{ runtimeId: string }>
  piConnectionRename?(id: string, name: string): Promise<void>
  piConnectionKey?(id: string, key: string): Promise<void>
  piConnectionRemove?(id: string): Promise<void>
}
