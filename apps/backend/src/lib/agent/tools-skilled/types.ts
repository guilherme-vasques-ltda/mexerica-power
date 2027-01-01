// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AskedOptionDetail, OptionDetail } from '@/mexerica/option-images/types'

export type SlackReactToolInput = {
  action: 'add' | 'remove'
  // Slack emoji short name without colons, e.g. 'eyes', 'tada', 'white_check_mark'.
  name: string
}

export type SlackReactToolResult = {
  ok: boolean
  action: SlackReactToolInput['action']
  name: string
  error?: string
}

export type SlackHistoryToolInput = {
  limit?: number
  cursor?: string
  oldest?: string
  latest?: string
  files?: boolean
}

export type SlackHistoryToolResult = {
  ok: boolean
  channel: string
  messages?: Record<string, unknown>[]
  hasMore?: boolean
  nextCursor?: string
  note?: string
  error?: string
}

export type SlackSearchToolInput = {
  query: string
  limit?: number
}

export type SlackSearchToolResult = {
  ok: boolean
  results?: {
    channel?: string
    author?: string
    ts?: string
    text?: string
    permalink?: string
  }[]
  error?: string
}

export type ExplicitUserDecision = {
  category: 'preference' | 'approval' | 'credential' | 'integration' | 'risk_tradeoff' | 'computer'
  question: string
  /** Markdown context the user decides from without reading the chat. */
  body?: string
  options?: string[]
  /** Any number of `options` may be picked. */
  multiSelect?: boolean
  /** Related questions answered together; `question` is their headline. */
  questions?: DecisionQuestion[]
  /** Transfer groups the agent pushed, shown as file cards with the question. */
  files?: string[]
}

export type DecisionQuestion = {
  question: string
  options?: string[]
  multiSelect?: boolean
  /** Mexerica: more about an option; kept with resolved ids, asked with file names. */
  optionDetails?: (OptionDetail | AskedOptionDetail)[]
}

// Slack-specific hooks of a turn; the reply itself is posted by lib/slack/stream-sink.ts.
export type SlackReplyToolContext = {
  // Adds/removes an emoji reaction on the user message that started the turn.
  // Present only for Slack, so slack_react is
  // registered only when this is defined.
  react?: (input: SlackReactToolInput) => Promise<SlackReactToolResult>
  // Reads only the originating channel; the caller cannot select another one.
  history?: (input: SlackHistoryToolInput) => Promise<SlackHistoryToolResult>
  // Searches the connected Slack workspace via assistant.search.context.
  // Reports search-unavailable (ok:false) when the workspace's bot token lacks
  // the search:read.* scopes instead of throwing.
  search?: (input: SlackSearchToolInput) => Promise<SlackSearchToolResult>
}

export type LarkReplyToolContext = {
  sender?: { openId: string; displayName?: string | null }
}
