// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CloudKeysAsk } from '../../shared/mexerica/cloud-keys.ts'
import type { OptionDetail, RecordedDetails } from '../mexerica/option-images/model.ts'
import type { ToolRisk } from '../mexerica/outside-signals/tool-risk.ts'
import type { Payment } from '../mexerica/payment-card/payment-field.ts'
import type { PersonalCredentialProvider } from '../types/team.ts'

/** The desktop a `computer` request hands over: its Box, its X display, and the title its card shows. */
export type ComputerDesktop = { deviceId: string; display: number; title: string }

/** A `computer` card's own answers: hand the desktop back, or skip the step. */
export const COMPUTER_OPTIONS = ["I'm done", 'Skip'] as const

/** A question an agent asked with request_user_decision, as the conversation keeps it while open. */
export type AgentInputRequest = {
  /** Server permits files on the free-text parts of this particular question. */
  answerFiles?: true
  /** The request_user_decision tool call id. */
  id: string
  category: string
  question: string
  /** Markdown the agent wrote so the question can be decided without the chat. */
  body?: string
  options?: string[]
  /** Any number of `options` may be picked. */
  multiSelect?: boolean
  /** Related questions answered together; `question` is their headline. */
  questions?: {
    question: string
    options?: string[]
    multiSelect?: boolean
    optionDetails?: OptionDetail[]
  }[]
  /** Mexerica: more about one of `options`; only its owner gets the picture. */
  optionDetails?: OptionDetail[]
  /** Transfer groups the agent pushed, shown as file cards with the question. */
  files?: string[]
  /** The secret a `credential` request asks for, the providers an `integration` one connects (any access) or the member's own credentials it asks for (only selecting one answers), or the plan it approves. */
  secretName?: string
  /** The details a `credential` request asks for in one card, and the site they are entered on. */
  fields?: { name: string; label: string }[]
  site?: string
  /** Mexerica: `vault` when the card saves the secret to the person's Vault (mexerica/vault-card). */
  secretDestination?: 'vault'
  providers?: string[]
  credentials?: { provider: 'personal'; id: PersonalCredentialProvider }[]
  planId?: string
  /** The tool call a Desktop-listed `tool-approval` row allows or denies; the server never sends one. */
  toolCallId?: string
  approvalWaitId?: string
  approvalTimedOut?: boolean
  approvalNeedsDetails?: boolean
  approvalTitle?: string
  approvalAskAgain?: boolean
  approvalExplainable?: boolean
  /** What that call was given, shown as in the Task panel. */
  input?: unknown
  /** Mexerica: why the external tool that call uses deserves attention. */
  risk?: ToolRisk
  /** Mexerica: what that call pays. */
  payment?: Payment
  /** The desktop a `computer` request hands over. */
  desktop?: ComputerDesktop
  /** A Mexerica Plugins card (`preference`): the service it connects, absent for an MCP server. */
  mexericaConnect?: { service?: string }
  /** A settings authorization card (`preference`): the change a Bot proposed. */
  mexericaSettings?: { proposalId: string }
  /** Mexerica: the project's keys a cloud computer's work asks for (mexerica/cloud-keys). */
  cloudKeys?: CloudKeysAsk
  /** Mexerica: whether the Bot can be asked to say it in other words, and what it said. Absent from a server without it. */
  explain?: { status: 'available' | 'pending' | 'used'; text?: string }
  askedAt: string
  /** Set aside by its owner: out of the Inbox until then (ISO), still answerable in its chat. */
  snoozedUntil?: string
  /** When the agent last rewrote it with update_user_decision. */
  updatedAt?: string
  /** Mexerica: which wording of the question this is; sent back with an answer. Absent from a server without it. */
  revision?: number
  status: 'open' | 'answered' | 'dismissed'
}

export type AgentApprovalCard = {
  waitId: string
  toolCallId: string
  toolName: string
  askedAt: string
  status: 'waiting' | 'timed_out' | 'finished' | 'answered' | 'answered_in_chat'
  canAnswer: boolean
  chatClosable?: boolean
  /** The server queues a separate message while this approval is waiting. */
  canQueueMessage?: boolean
  /** Mexerica (MEP-1830): the server can say the waiting action in plain words. */
  explainable?: boolean
  late?: boolean
  /** What it asks, keys masked; only for the person it waits for, and absent from an older server. */
  action?: {
    title?: string
    description?: string
    command?: string
    input?: string
    payment?: unknown
  }
  /** The server takes `again` and `dismiss`, which allow nothing. */
  askAgain?: boolean
  delivery?: 'pending' | 'delivered' | 'failed'
}

export type AgentDecisionCardState = {
  approvalCards?: AgentApprovalCard[]
  answeredInChat?: { requestId: string; messageId?: string }[]
  /** Mexerica: the option details of closed questions, sent to their owner. */
  closedOptionDetails?: ({ requestId: string } & RecordedDetails)[]
}
