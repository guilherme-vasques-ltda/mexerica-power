import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { UsageEvent } from '../resource-monitor/worker.ts'
import type { PreparedSummary } from './background-summary-request.ts'
import type { SummaryReading } from './background-summary.ts'
import type { ManagedGrant } from './managed.ts'
import type { NativeMessage } from './native-transcript.ts'
import type { PlanLedger, SealedPlanTurn } from './plan-turn.ts'
import type { AttachmentIntent } from './responses-attachment-host.ts'
import type { ResponsesHistory } from './responses-history.ts'
import type { ModelCallUsage } from './responses-turn-usage.ts'
import type { SelectedVideoCallback } from './selected-video-admission.ts'
import type { TopicRelayScope } from './topic-relay.ts'

export type EngineTool = {
  name: string
  description: string
  parameters: Record<string, unknown>
  run: (args: unknown, signal: AbortSignal, plan?: SealedPlanTurn) => Promise<string>
}

export type Turn = {
  conversation: string
  model?: string
  revision?: string
  tools?: readonly EngineTool[]
  topicScope?: TopicRelayScope
  planLedger?: PlanLedger
  preparePlan?: (
    signal: AbortSignal,
  ) => Promise<Required<Pick<Turn, 'tools' | 'planLedger' | 'systemPrompt'>> | undefined>
  systemPrompt?: string
  prompt: string
  /** Brings the prompt later: the process gets ready and waits for it. */
  starts?: Promise<string>
  text: (part: string) => void
  history?: readonly NativeMessage[]
  postedText?: () => readonly string[]
  onModelCall?: (call: ModelCallUsage) => void
  signal?: AbortSignal
  monitorStop?: () => void
  grant?: ManagedGrant
  attachments?: AttachmentIntent
  selectedVideo?: SelectedVideoCallback
  selectedVideoDispatched?: () => void
  access?: {
    team: string
    chat: string
    instanceId: string
    sessionEpoch?: string
    token: () => string
    cancel: () => void
  }
}

export type Launch = {
  home: string
  bytes: Buffer
  signal: AbortSignal
  monitorAccount?: AbortSignal
  protocol: ProviderProtocol
  model: string
  history?: unknown[]
  responses?: Pick<ResponsesHistory, 'key' | 'checkpoint'> & {
    prepareSummary?: number
    prepared?: PreparedSummary
  }
  claimToolCall?: (callId: string) => boolean
  responsesInput?: (body: Record<string, unknown>) => void
  tools: readonly EngineTool[]
  check: () => void
  key: () => Promise<string | null>
}

export type Reply = {
  history: unknown[]
  tokens: number
  checkpoint?: unknown
  operations?: unknown[]
  preparation?: SummaryReading
}
export type WorkerEvent =
  | { kind: 'ready'; executable: string; version: string; home: string }
  | { kind: 'settings'; settings: unknown }
  | { kind: 'text'; text: string }
  | { kind: 'modelCallUsage'; call: ModelCallUsage }
  | { kind: 'tool'; name: string; args: unknown; id?: string; hasFollowers?: boolean }
  | { kind: 'planBoundary'; name: string; started: boolean }
  | UsageEvent
  | ({ kind: 'done' } & Reply)
  | { kind: 'error'; reason?: 'invalid_messages_action' }
