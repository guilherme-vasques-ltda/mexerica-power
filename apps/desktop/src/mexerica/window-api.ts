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
  /** Refused when `account` is no longer the signed-in one: a take never goes out under another. */
  mexericaTranscribe(
    account: string,
    provider: VoiceProvider,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ): Promise<{ text: string; language: string | null }>
  /** The server's own dictation, under `account` only, with the AI sharing notice and no redirect. */
  mexericaTranscribeOnServer(
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ): Promise<{ text: string; language: string | null }>
  /** `<user>@<server>` of the signed-in account, which a take is sent under. */
  mexericaDictationAccount(): Promise<{ account: string; safe: boolean } | null>
  mexericaStopSpeaking(requestId: string): Promise<void>
  mexericaReadingStarted(): Promise<void>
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
