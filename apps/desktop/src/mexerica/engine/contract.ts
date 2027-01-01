import type { GoogleAccessApi } from '../../../shared/mexerica/google-access'
import type { CompatibleProtocol, CustomProviderSaved } from '../compatible-provider-types'
import type { CardId } from '../connect-ai/connectAiDraft'

export type EngineOrigin = {
  origin: 'embedded' | 'external'
  vps?: true
  profileMissing?: true
  version: string
  sourceInstanceId?: string
  model?: string
  models?: string[]
  kind?: 'card' | 'managed'
}
export type Profile = {
  instanceId: string
  /** This connection was created directly here, even if later paired with OpenCode. */
  primary?: true
  label: string
  number?: number
  customLabel?: string
  imported?: true
  card: CardId
  model: string
  sourceInstanceId?: string
  kind: 'card' | 'managed'
}
export type LocalEngine = {
  build: string
  canSwitchProfiles?: true
  legacy?: { instanceId: string; card: CardId }[]
  canChooseModels?: true
  /** Cards this server took out of the Engine. */
  cardsOff?: CardId[]
  profiles: (Profile & {
    ready: boolean
    runtimeId: string
    protocol?: CompatibleProtocol
    models?: string[]
    decisionModels?: string[]
    /** The connection Pi keeps on this computer with the same key at the same address. */
    piConnection?: string
    /** Hidden by the owner and still offered by the provider. */
    hiddenModels?: string[]
  })[]
}
export type EngineSetup = {
  card: CardId
  label: string
  instanceId?: string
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

export type EngineApi = GoogleAccessApi & {
  engineEnabled(): Promise<boolean>
  engineDefault(
    team: string,
    source: string,
    model?: string,
  ): Promise<import('../../types/runtime').RuntimeInstance | null>
  engineOffer(): Promise<LocalEngine | 'unsupported-linux' | null>
  engineConnect(team: string, setup: EngineSetup): Promise<LocalEngine['profiles'][number]>
  engineRename(instance: string, label: string): Promise<void>
  engineAdoptLegacy(team: string, instance: string): Promise<LocalEngine['profiles'][number] | null>
  engineModels(
    instance: string,
    action: 'read' | 'refresh' | { visible: string[]; showNew: boolean },
  ): Promise<{
    showNew: boolean
    /** `kind` is what the model makes when it is not text; older apps leave it out. */
    models: { id: string; visible: boolean; kind?: 'image' | 'video' | 'audio' }[]
  }>
  engineRemove(instance: string): Promise<void>
  engineChange(input: EngineSwitch): Promise<{ runtimeId: string }>
}
