import type { StartChatArgs } from '../../electron/agent/chat-shared.ts'

export type OutboxLocation = {
  userId: string
  teamId: string
  /** Null on the new conversation page: the first messages of conversations not started yet. */
  sessionId: string | null
}

/** What a send says besides its message; the fields a normal send would have carried. */
export type OutboxRequest = Pick<
  StartChatArgs,
  | 'locale'
  | 'credentialAccess'
  | 'permissionMode'
  | 'agentRuntime'
  | 'runtimeId'
  | 'initialSessionConfig'
  | 'workspace'
  | 'mexericaProjectId'
  | 'mexericaProjectGroupId'
>

export type OutboxMessage = { id: string; role: string; parts: unknown[]; metadata?: unknown }

export type OutboxSend = {
  message: OutboxMessage
  request: OutboxRequest
  filePaths: string[]
  /** This message starts its conversation. */
  first: boolean
}

export type OutboxItem = {
  id: string
  sessionId: string
  text: string
  files: string[]
  /**
   * `offline`: never left this device. `unconfirmed`: it may have arrived, and sending it again
   * cannot run it twice. `failed`: refused or too old, and only its person sends it again.
   */
  state: 'offline' | 'unconfirmed' | 'failed'
  /** Percent of its files already on the server, while they go. */
  progress?: number
  /** The AI could not take it yet; `failed` with it, the tries ran out. */
  busy?: true
}

export type OutboxCommand =
  | { type: 'list' }
  | { type: 'enqueue'; send: OutboxSend }
  | { type: 'retry' | 'discard'; id: string }

export type OutboxReply = { items: OutboxItem[] }

/** Sent to every window when the server took a message this device kept. */
export type OutboxDelivered = { sessionId: string; id: string }
