import type { ChatConnectAnswer, ChatConnectAnswered } from './chat-connect/contract'
import type {
  CatalogCapabilities,
  CatalogConnection,
  CatalogConnectionResult,
  CatalogPage,
  CatalogProject,
  CatalogWaitingChoice,
} from './composio/contract'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
  NamedConnection,
} from './connection-names'
import type { QueueCapabilities } from './queue/contract'
import type { BotReactionsPreference, ReactionCapabilities } from './reactions/contract'
import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './voice/contract'
import type { RealtimeChoice, RealtimeConnection, RealtimeOptions } from './voice/realtime-contract'

/** The bridge calls Mexerica adds to the Desktop window API. */
export type MexericaWindowApi = {
  atlasCatalogCapabilities(): Promise<CatalogCapabilities>
  atlasCatalogServices(query: { q?: string; cursor?: string; team?: string }): Promise<CatalogPage>
  atlasCatalogConnections(teamId: string): Promise<CatalogConnection[] | null>
  atlasStartCatalogConnection(teamId: string, toolkit: string, again?: string): Promise<void>
  atlasConnectCatalogInWindow(teamId: string, toolkit: string): Promise<CatalogConnectionResult>
  atlasStartCatalogKeyConnection(teamId: string, toolkit: string, again?: string): Promise<void>
  atlasRequestCatalogSetup(teamId: string, toolkit: string): Promise<void>
  atlasChatConnectAnswer(teamId: string, answer: ChatConnectAnswer): Promise<ChatConnectAnswered>
  atlasBindCatalogProject(teamId: string, id: string, project: CatalogProject): Promise<void>
  atlasCatalogConnectionAsNew(state: string): Promise<CatalogConnectionResult>
  atlasWaitingCatalogConnections(teamId: string): Promise<CatalogWaitingChoice[]>
  atlasForgetCatalogConnection(state: string): Promise<void>
  atlasRemoveCatalogConnection(teamId: string, id: string): Promise<void>
  onCatalogConnectionDeepLink(cb: (payload: CatalogConnectionResult) => void): () => void
  atlasConnectionNames(target: ConnectionNameTarget): Promise<NamedConnection[] | null>
  atlasRenameConnection(target: ConnectionNameTarget, change: ConnectionRenameChange): Promise<void>
  mexericaVoiceCapabilities(): Promise<VoiceCapabilities | null>
  mexericaVoiceKeys(): Promise<VoiceKey[]>
  mexericaSaveVoiceKey(provider: VoiceProvider, key: string): Promise<VoiceKey>
  mexericaTestVoiceKey(provider: VoiceProvider): Promise<VoiceKey>
  mexericaRemoveVoiceKey(provider: VoiceProvider): Promise<void>
  mexericaSpeak(
    requestId: string,
    provider: VoiceProvider,
    text: string,
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer> }>
  mexericaStopSpeaking(requestId: string): Promise<void>
  mexericaReadingStarted(): Promise<void>
  mexericaLiveCallOptions(provider: VoiceProvider): Promise<RealtimeOptions>
  mexericaLiveCallConnect(
    provider: VoiceProvider,
    choice: RealtimeChoice & { language: string },
    offerSdp: string,
  ): Promise<RealtimeConnection>
  mexericaLiveCallPreview(
    provider: VoiceProvider,
    voice: string,
    language: string,
    model?: string,
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer> }>
  onMexericaStopReading(cb: () => void): () => void
  mexericaQueueCapabilities(): Promise<QueueCapabilities>
  mexericaReorderQueue(
    sessionId: string,
    ids: string[],
    teamId?: string,
  ): Promise<{ ok: boolean; ids: string[] }>
  mexericaReactionCapabilities(): Promise<ReactionCapabilities>
  mexericaBotReactions(): Promise<BotReactionsPreference>
  mexericaSetBotReactions(on: boolean): Promise<BotReactionsPreference>
}
