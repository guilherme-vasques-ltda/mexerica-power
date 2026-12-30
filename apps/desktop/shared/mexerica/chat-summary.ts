// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { WorkImagePage } from './work-images.ts'

export type DirectExcerptQuestionScope = { teamId: string; sessionId: string; directBotId: string }
export type DirectExcerptQuestionSource = { messageId: string; revision: number }
export type ExcerptAnswer = { text: string; revision?: number }

export type ExcerptQuestion = {
  teamId: string
  sessionId: string
  directBotId?: string
  messageId: string
  excerpt: string
  question: string
  locale: string
  previous?: { revision: number; question: string; answer: string }
}

export type ChatSummaryKind = 'asked' | 'happened' | 'pending'
/** `revision` names the text the message had: with a new text it has another one. */
export type ChatSummarySource = { messageId: string; index: number; revision: string }
export type ChatSummaryItem = {
  kind: ChatSummaryKind
  text: string
  /** The messages that say it, never empty. */
  sources: ChatSummarySource[]
}
export type ChatSummary = {
  version: 1
  sessionId: string
  items: ChatSummaryItem[]
  /** Older messages, or the end of long ones, were not read. */
  partial: boolean
}
export type ChatSummarySources = { version: 1; sessionId: string; messageIds: string[] }

export type ChatSummaryWindowApi = {
  /** False on a server that has no summaries: the button does not appear. */
  mexericaWorkImages(
    teamId: string,
    sessionId: string,
    before?: string,
  ): Promise<WorkImagePage | null>
  mexericaChatSummaryAvailable(): Promise<boolean>
  mexericaExcerptQuestionAvailable(
    scope?: DirectExcerptQuestionScope,
    source?: DirectExcerptQuestionSource,
  ): Promise<boolean>
  mexericaAskExcerpt(id: string, request: ExcerptQuestion): Promise<ExcerptAnswer>
  mexericaCancelExcerpt(id: string): Promise<void>
  mexericaChatSummary(teamId: string, sessionId: string, locale: string): Promise<ChatSummary>
  /** Which of these messages the person can still read, with the text they had. */
  mexericaChatSummarySources(
    teamId: string,
    sessionId: string,
    sources: Pick<ChatSummarySource, 'messageId' | 'revision'>[],
  ): Promise<ChatSummarySources>
}
