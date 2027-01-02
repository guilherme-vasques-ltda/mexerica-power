// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentCredentialSelection } from './types-credentials'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { SpanLike } from '@/lib/agent/tracing'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { IdleReplay } from '@/mexerica/idle-replay/replay'
import type { PostDraft } from '@/mexerica/live-reply/reader'
import type { UIMessage } from 'ai'

export type AgentChatBody = {
  id: string
  teamId?: string
  /** Mexerica (MEP-725): the app may post this message again; it runs once (chat-receipts/send-once). */
  sendOnce?: boolean
  messages: UIMessage[]
  /** Absolute transcript index of messages[0]. When > 0 the client holds only
   *  a tail of the transcript (paginated open) and the server prepends the
   *  stored prefix [0, baseIndex) before the request is processed. Omitted or
   *  0 = messages is the full transcript (legacy behaviour). */
  baseIndex?: number
  streamId?: string
  resume?: boolean
  resumeFrom?: number
  /** Mexerica: this reader draws a post its Bot is still writing (mexerica/live-reply). */
  postDrafts?: boolean
  // Set by the client when the previous turn ended without a turn-complete
  // signal — injects a system message asking the model to pick up from the
  // partial state in the transcript rather than treating the request as a new
  // user turn.
  continueAfterInterruption?: boolean
  /** Why the turn is being continued. 'permission-decision' = an admin just
   *  approved/rejected an inline permission proposal; the continuation nudge is
   *  reframed so the model reads the tool result as authoritative instead of
   *  treating the clean pause as an interruption to re-verify. */
  resumeReason?: 'permission-decision' | 'approval-decision' | 'client-tool'
  credentialAccess?: AgentCredentialSelection
  /** The authorization mode the client started this conversation in. Honoured
   *  only on the first turn, including a row created by transcript sync. */
  permissionMode?: 'auto' | 'bypass'
  agentRuntime?: OpenAbProvider
  runtimeId?: string
  /** Mexerica (MEP-1414): a new task runs on a cloud computer, made for it. Its owner's first turn only. */
  place?: 'cloud'
  /** Model settings picked before the conversation had a session; applied when one starts. */
  initialSessionConfig?: RuntimeDefaults
  /** The folder a new task works in, on the runtime it starts on. Honoured only on the owner's first turn. */
  workspace?: { kind: 'folder'; path: string }
  /**
   * Mexerica (MEP-2722): nothing changes until the person approves the plan. `workspace` is then the
   * copy the plan is made in, and `source` the project's own folder. The owner's first turn only.
   */
  planFirst?: { source: string }
  /** The Mexerica project a new task opens in (MEP-500). Honoured only on the owner's first turn. */
  mexericaProjectId?: string
  /** The person's group in that project the new task opens in (MEP-620). Honoured with the project. */
  mexericaProjectGroupId?: string
  /** The open question this message answers; it is resolved when the turn is admitted. */
  decisionReplyTo?: string
  /**
   * Mexerica (MEP-796): its sender chose to wait up to 24 hours for an offline computer. Used
   * only when the computer is offline; `intentId` makes a retried request the same wait.
   */
  computerWait?: { intentId: string }
  /**
   * Mexerica (MEP-796): `ask` makes a send that would queue for an offline computer answer
   * `409 computer_wait_available` instead, with nothing queued, so the sender can choose.
   */
  offlineComputerPolicy?: 'ask'
  clientCapabilities?: {
    /** Mexerica (MEP-1539): the client reads, from the open stream, that a send was not stored. */
    notStored?: boolean
    localTools?: boolean
    /** The client draws the secure input card for a secret the agent asks for, as the phone apps do. */
    secretCard?: boolean
    /** The client reads a 202 for a queued message. Without it, a queued send gets an SSE that ends at once. */
    serverQueue?: boolean
    /** Chart types this client can render (e.g. `['area', 'bar', 'line', 'pie', 'donut']`). */
    chartTypes?: string[]
    /** Chat UI blocks this client draws, as catalog ids (e.g. `['callout@1']`); MEP-1091. */
    uiCatalog?: string[]
    /** The client shows what was done without asking, with its undo (MEP-1707). */
    actionUndo?: boolean
    /** That undo covers an edit in My tasks too (MEP-1983). */
    taskUndo?: boolean
    /** The client draws the card of a paused turn and sends Continue, Reassign and Cancel (MEP-1574). */
    turnPause?: boolean
  }
}

export type { AgentCredentialSelection, AgentCredentialOptions } from './types-credentials'

export type InternalChatCtx = {
  requestId: string
  streamId: string
  // The actor whose permissions, credentials, memory and audit identity apply
  // to this turn.
  userId: string
  // Shared external threads keep a single durable conversation owned by the
  // user who created it. Omitted for ordinary single-user turns.
  conversationOwnerUserId?: string
  locale: string
  currentUrl: string | null
  localToolsEnabled: boolean
  secretCardEnabled?: boolean
  actionUndo?: boolean
  taskUndo?: boolean
  chartTypes?: string[]
  uiCatalog?: string[]
  turnPauseClient?: boolean
  /** The app that sent the turn (requestClient), for the record of settings it picks. */
  client?: string
  // Kubeconfig context the desktop's current workspace tab is bound to (sent
  // via X-Atlas-Kube-Context). Plumbed into the system prompt so the agent
  // knows which `context` to pass to typed K8s tools like port_forward_start
  // — without it the agent has to guess or call kubectl config get-contexts.
  kubeContext: string | undefined
  // Architecture diagram the desktop's current tab has open (X-Atlas-Diagram-Id).
  // When present, the agent gets the arch_* editing tools scoped to this diagram.
  canvasContext?: string
  diagramId: string | undefined
  // Whether this turn originated from an interactive in-app session (the Nuphos
  // web/desktop UI) vs. an automated trigger or external channel (cron, Slack,
  // Discord). The plan-gating rubric keys on this instead of having the model
  // infer the origin — external turns must never emit a plan card.
  isInApp: boolean
  // Session origin for the trigger tools' self-replication guard: sessions
  // fired BY a trigger must not create new triggers. Interactive channels are 'user'.
  agentOrigin: AgentSessionOrigin
  // Names the chat client this turn is read in ("a Slack thread", "a Lark
  // chat"). Stated to the model rather than left for it to infer from the
  // rendered message, for the same reason isInApp exists: an inference buried
  // in the user's text loses to the explicit instructions around it.
  chatSurface?: string
  signedIn?: boolean
  catalogSignInId?: string
}

export type AgentRunSubscriber = {
  poke: () => void
}

export type AgentRun = {
  key: string
  streamId: string
  sessionId: string
  userId: string
  trace?: AgentRunTrace
  /**
   * Mexerica (MEP-2052): the turn's key on record, in its session and in its Redis lease, so the
   * replica that carries it on after a restart finds it. Never the client's X-Request-Id (MEP-900).
   */
  executionId?: string
  /** Mexerica (MEP-2052): its actor sent the message, so a teammate's turn acts as them, also when resumed. */
  humanTurn?: boolean
  // A turn the runtime started on its own: shown live, never a session claim.
  runtimeOwned?: boolean
  /** The channels whose posts started or were steered into this turn. */
  channelIds?: string[]
  /** Every message the turn started with was a channel's wake-up notice. */
  channelWoken?: boolean
  frames: string[]
  /** Mexerica: the posts its Bot is writing, once a reader asks. Never frames: not kept or mirrored. */
  postDrafts?: Map<string, PostDraft>
  idleReplay?: IdleReplay
  /** The last runtime snapshot this run carried, to drop an unchanged repeat. */
  lastRuntimeSnapshot?: string
  /** The slash commands a snapshot last carried; later ones leave unchanged ones out. */
  lastRuntimeCommands?: string
  done: boolean
  // Latest finishReason observed from streamText's onFinish. Stays undefined
  // when the run aborts/errors before onFinish fires, which is exactly the
  // signal pumpAgentResponseToRun uses to suppress the turn-complete frame.
  lastFinishReason?: string
  /** Mexerica (MEP-1627): the provider itself ended the turn, not a limit, a refusal or a Stop. */
  ranToEnd?: true
  /** Mexerica (MEP-1768): an automation run with no news, so its end tells nobody. */
  noNews?: string
  /** Mexerica (MEP-1539): refused or stopped before it was stored, so its end tells nobody. */
  notStored?: true
  /** The turn ended because a command needs the user's authorization. The pump
   *  emits a clean turn-complete (NOT turn-paused) so the desktop does NOT
   *  auto-resume — it must wait for the user's approve/deny. */
  awaitingAuthorization?: boolean
  /** The runtime parked this turn on a blocking decision of this kind. */
  awaitingDecision?: string
  approvalPushed?: boolean
  activityRecorded?: Promise<void | import('@/mexerica/push-read/signals').Reply>
  abortController: AbortController
  subscribers: Set<AgentRunSubscriber>
  createdAt: number
  lastAccessAt: number
  /** When this run last APPENDED a frame. Distinct from `lastAccessAt`, which a
   *  reader attaching to the stream also refreshes: a client resuming a dead
   *  run every few seconds keeps that one warm forever, which is precisely the
   *  case the stall sweeper has to catch. */
  lastFrameAt: number
  /** Latest prep phase and when it started, so each transition can be timed. */
  currentPhase?: string
  phaseStartedAt?: number
  /** Absolute wall-clock deadline for headless turns; undefined in-app, where
   *  the user can stop the turn themselves. */
  deadlineAt?: number
  cleanupTimer?: ReturnType<typeof setTimeout>
  /** Releases the Redis ownership lease + stops the heartbeat. No-op when
   *  Redis is disabled. */
  releaseOwnership: () => void
}

export type AgentRunTrace = {
  requestId: string
  userId: string
  sessionId: string
  teamId?: string
  streamId: string
  route: string
  method: string
  chatSpan?: SpanLike
  streamSpan?: SpanLike
}

export type ResumeParams = {
  requestId: string
  userId: string
  runOwnerUserId: string
  sessionId: string
  teamId: string | undefined
  streamId: string
  body: AgentChatBody
  readOnlyResume: boolean
}
