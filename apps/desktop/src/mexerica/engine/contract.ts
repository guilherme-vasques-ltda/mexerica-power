import type { CompatibleProtocol, CustomProviderSaved } from '../compatible-provider-types'
import type { Change, Consultation, Consultations, Scope } from './consultations'
import type { CardId } from '../connect-ai/connectAiDraft'

export type EngineOrigin = {
  origin: 'embedded' | 'external'
  vps?: true
  box?: true
  profileMissing?: true
  version: string
  sourceInstanceId?: string
  model?: string
  kind?: 'card' | 'managed'
}
export type Profile = {
  instanceId: string
  /** This connection was created directly here, even if later paired with OpenCode. */
  primary?: true
  label: string
  card: CardId
  model: string
  sourceInstanceId?: string
  kind: 'card' | 'managed'
}
export type LocalEngine = {
  workspaceVersion?: 1 | 2 | 3 | 4 | 5 | null
  build: string
  profiles: (Profile & { ready: boolean; runtimeId: string; protocol?: CompatibleProtocol })[]
}
export type EngineSetup = {
  card: CardId
  label: string
  value?: CustomProviderSaved & { apiKey?: string }
  model?: string
}
export type EngineSwitch = {
  recover?: true
  model?: string
  teamId: string
  sessionId: string
  fromRuntimeId: string
  runtimeId: string
}

export type EngineApi = {
  consultations(scope: Scope): Promise<Consultations | null>
  consultation(scope: Scope, change: Change): Promise<Consultation | null>
  onEngineHistoryChanged(refresh: () => void): () => void
  engineHistory(team: string, chat: string): Promise<CommandRecord[] | null>
  engineStop(team: string, chat: string, id: string): Promise<boolean>
  engineEnabled(): Promise<boolean>
  engineWorkspace(input: WorkspaceChoice): Promise<boolean>
  engineDefault(
    team: string,
    source: string,
    model?: string,
  ): Promise<import('../../types/runtime').RuntimeInstance | null>
  engineOffer(): Promise<LocalEngine | 'unsupported-linux' | null>
  engineConnect(team: string, setup: EngineSetup): Promise<LocalEngine['profiles'][number]>
  engineRemove(instance: string): Promise<void>
  engineChange(input: EngineSwitch): Promise<{ runtimeId: string }>
}

export type CommandRecord = {
  id: string
  root: string
  command: string
  time: number
  state: 'running' | 'completed' | 'stopped'
  exitCode?: number
}

export type WorkspaceChoice = {
  teamId: string
  sessionId: string
  runtimeId: string
  version: 1 | 2 | 3 | 4 | 5
  action: 'select' | 'disconnect'
}
