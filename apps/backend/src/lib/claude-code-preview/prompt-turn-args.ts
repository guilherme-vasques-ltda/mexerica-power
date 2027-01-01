// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AcpHttpMcpServer, PreviewAgentUpdate } from './openab-acp-client'
import type { OpenAbPermissionHandler, OpenAbSessionRuntime } from './openab-acp-session'
import type { ProjectMemoryGrant } from './private-task'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { CompactionTarget } from '@/mexerica/auto-compaction/policy'
import type { ComputerWaitDelivery } from '@/mexerica/computer-wait/dispatch'
import type { EngineTopicRelay } from '@/mexerica/engine/topic-host'
import type { ProjectFolderGrant } from '@/mexerica/projects/agent-folder'
import type { RuntimeAttachment } from './runtime-attachments'
import type { TeamRuntimeEndpoint, TeamSession } from './team-openab-runtime'
import type { renewTurnCredentials } from './turn-credential-renewal'

export type PromptTurnArgs = {
  publicSearchRevision?: string
  teamId: string
  conversationId: string
  userId: string
  /** Durable conversation owner, when it differs from the turn's actor. */
  conversationOwnerUserId?: string
  /** Immutable turn key and origin for this turn; carried into handoffs. */
  turnKey?: string
  turnOrigin?: AgentSessionOrigin
  turnHuman?: boolean
  /** The input of a native delegated turn, stamped by the backend. */
  delegationInputId?: string
  /** Mexerica: the server's key of the round this turn starts on a person's computer (MEP-1488). */
  undoKey?: string
  /** Mexerica: the owner, when this turn is their own request (own-request.ts). */
  ownRequest?: string
  /** The server-identified first input of a private project job. */
  openingProjectRequest?: string
  engineTopicRelay?: EngineTopicRelay
  locale: string
  /** What Nuphos adds to the turn, sent in the blocks before the user's own text. */
  message: string
  personalMemory?: (session: TeamSession) => Promise<string | undefined>
  projectMemory?: (session: TeamSession) => Promise<ProjectMemoryGrant | undefined>
  /** Mexerica (MEP-2839): the project's folder, for the project's own Bot and this message only. */
  projectFolder?: () => Promise<ProjectFolderGrant | undefined>
  /** The user's own words, sent last so a leading slash command reaches the agent. */
  text: string
  attachments?: RuntimeAttachment[]
  /** It goes on with a turn a usage limit cut, which only the session that ran it can. */
  continuesCutTurn?: true
  endpoint: TeamRuntimeEndpoint
  mcpServers?: AcpHttpMcpServer[]
  /** Nuphos context appended to Claude Code's system prompt (session-scoped). */
  systemPrompt?: string
  /** Session-scoped environment and native skills materialized before discovery. */
  runtime?: OpenAbSessionRuntime
  /** History preamble, resolved lazily when creating a fresh inner session. */
  freshDriveEdit?: () => Promise<string | null>
  freshSessionMessage?: (uncertain?: boolean) => string
  signal: AbortSignal
  triggerTimeoutMs?: number
  onTextDelta: (
    text: string,
    metadata?: import('./preview-agent-update').PreviewTextMetadata,
  ) => void
  onAgentUpdate?: (update: PreviewAgentUpdate) => void
  onPermissionRequest?: OpenAbPermissionHandler
  authorizeComputerWait?: () => Promise<ComputerWaitDelivery>
  onPromptAccepted?: () => void
  /** Asked last, before the agent gets the prompt. False when it must not get it. */
  beforePrompt?: () => Promise<boolean>
  /** Stable execution id (`activeTurnKey`) sent to OpenAB so runtime steering binds to this turn (MEP-900). */
  executionId?: string
  captureCompletionSnapshot?: boolean
  compaction?: { target?: CompactionTarget }
  /** Mints this turn's runtime env again; the running session gets it every 10 minutes. */
  renewRuntimeEnv?: Parameters<typeof renewTurnCredentials>[0]['mint']
}
