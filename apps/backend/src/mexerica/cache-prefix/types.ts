export type TextContentPart = {
  readonly type: 'text'
  readonly text: string
}

export type ToolCallRecord = {
  readonly id: string
  readonly type: 'function'
  readonly function: {
    readonly name: string
    readonly arguments: string
  }
}

export type SystemChatMessage = {
  readonly role: 'system' | 'developer'
  readonly content: string
}

export type UserChatMessage = {
  readonly role: 'user'
  readonly content: string | readonly TextContentPart[]
}

export type AssistantChatMessage = {
  readonly role: 'assistant'
  readonly content: string | null | readonly TextContentPart[]
  readonly tool_calls?: readonly ToolCallRecord[]
}

export type ToolChatMessage = {
  readonly role: 'tool'
  readonly tool_call_id: string
  readonly name?: string
  readonly content: string | null | readonly TextContentPart[]
}

export type ChatMessage =
  SystemChatMessage | UserChatMessage | AssistantChatMessage | ToolChatMessage

export type RecalledMemoryEntry = {
  readonly id: string
  readonly mode?: string
  readonly text: string
}

export type PendingTodoEntry = {
  readonly id: string
  readonly title: string
  readonly ageLabel?: string
}

export type PendingStateInput = {
  readonly inboxCount?: number
  readonly inboxOldestLabel?: string
  readonly todosTotal?: number
  readonly todos?: readonly PendingTodoEntry[]
}

export type VolatileStateInput = {
  readonly clientDate?: string
  readonly clientTime?: string
  readonly timeZone?: string
  readonly pending?: PendingStateInput
  readonly channels?: readonly string[]
  readonly activeTools?: readonly string[]
  readonly recalledMemories?: readonly RecalledMemoryEntry[]
  readonly turnNotes?: readonly string[]
  readonly rawTurnStateBlocks?: readonly string[]
}

export type BlockWindowPolicy = {
  readonly inlineWindow?: number
  readonly blockSize?: number
  readonly maxSpillEntries?: number
  readonly maxSpillLineChars?: number
  readonly maxDynamicStateBytes?: number
  readonly strictRoleAlternation?: boolean
  readonly preserveToolSteps?: boolean
}

export type ResolvedBlockWindowPolicy = {
  readonly inlineWindow: number
  readonly blockSize: number
  readonly maxSpillEntries: number
  readonly maxSpillLineChars: number
  readonly maxDynamicStateBytes: number
  readonly strictRoleAlternation: boolean
  readonly preserveToolSteps: boolean
}

export type StablePayloadInput = {
  readonly staticSystemSegments: readonly string[]
  readonly history: readonly ChatMessage[]
  readonly dynamicState?: VolatileStateInput
  readonly policy?: BlockWindowPolicy
}

export type StablePayloadResult = {
  readonly messages: ChatMessage[]
  readonly systemPrefixFingerprint: string
  readonly prefixFingerprint: string
  readonly prefixBytes: number
  readonly dynamicStateBytes: number
  readonly totalBytes: number
  readonly cutIndex: number
  readonly spilledCount: number
  readonly volatileBlocksMoved: number
  readonly coalescedMessages: number
}

export type GatewayPrefixReason =
  'disabled' | 'hosted' | 'ambiguous_history' | 'analysis_limit' | 'unchanged' | 'stabilized'

export type GatewayPrefixStats = {
  readonly enabled: boolean
  readonly changed: boolean
  readonly reason: GatewayPrefixReason
  readonly system_hash: string
  readonly prefix_hash: string
  readonly prefix_bytes: number
  readonly dynamic_state_bytes: number
  readonly volatile_blocks_moved: number
  readonly coalesced_messages: number
}
