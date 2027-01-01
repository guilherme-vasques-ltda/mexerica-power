export type PiProtocol = 'openai-chat' | 'anthropic-messages'
export type PiModel = {
  id: string
  contextWindow?: number
  maxTokens?: number
  reasoning?: boolean
  input?: readonly string[]
}
/** A connection as it may be shown: its key never leaves Pi's file. */
export type PiConnection = {
  id: string
  name: string
  baseUrl: string
  protocol: PiProtocol
  models: string[]
  ready: boolean
}
export const MAX_MODELS: number
export function piAgentRoot(home: string): string
export function listConnections(dir: string): PiConnection[]
export function connectionKey(dir: string, id: string): string | null
export function findConnection(
  dir: string,
  connection: { protocol: PiProtocol; baseUrl: string; key: string },
): string | undefined
export function addModels(dir: string, id: string, models: readonly PiModel[]): void
export function saveConnection(
  dir: string,
  connection: {
    id?: string
    name?: string
    protocol?: PiProtocol
    baseUrl?: string
    models: readonly (string | PiModel)[]
    key: string
    start?: boolean
  },
): string
export function renameConnection(dir: string, id: string, name: string): void
export function removeConnection(dir: string, id: string, homesRoot?: string): void
/** `project` and each team's answers, as google-access-record.ts writes them. */
export type PiGoogleAccess = { project?: unknown; teams?: Record<string, unknown> }
export function saveGoogleAccess(dir: string, id: string, change: PiGoogleAccess): void
