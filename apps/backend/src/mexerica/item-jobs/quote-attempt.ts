// An order keeps the identity of the work that can produce its quote, across later sightings.
import type { TriggerItem } from './item'
import type { AgentConversation } from '@/lib/agent/db/shared'

export type QuoteVersion = { versionId: string; deliverableId: string; revision: number }

export type QuoteAttempt = {
  jobId: string
  serial: number
  requestId: string
  at: Date
  project?: { projectId: string; botId: string }
  version?: QuoteVersion
  ambiguous?: true
  writeUnconfirmed?: true
  ended?: 'completed' | 'uncertain'
}

export const quoteRequestId = (id: string, serial: number) =>
  `item:${id.slice(0, 32)}:${String(serial)}`

export function isQuoteJob(
  row: TriggerItem,
  job: Pick<
    AgentConversation,
    | 'teamId'
    | 'userId'
    | 'sessionId'
    | 'parentSessionId'
    | 'delegation'
    | 'mexericaProjectId'
    | 'projectBotId'
    | 'archivedAt'
  >,
) {
  const quote = row.quote

  return Boolean(
    quote?.project &&
    row.teamId === job.teamId &&
    row.userId === job.userId &&
    row.sessionId === job.parentSessionId &&
    row.jobId === quote.jobId &&
    quote.jobId === job.sessionId &&
    quote.requestId === quoteRequestId(row._id, quote.serial) &&
    quote.requestId === job.delegation?.requestId &&
    job.delegation.ready &&
    quote.project.projectId === job.mexericaProjectId &&
    quote.project.botId === job.projectBotId &&
    !job.archivedAt,
  )
}

export function quotePrompt(row: TriggerItem | null, prompt: string) {
  if (!row?.quote?.project) return prompt

  return [
    prompt,
    'This job must create one new internal quote for its own order. Use project_deliverables with action "create", purpose "quote", a title and the full quote text as content. Use kind "file", with no link. Reuse neither an old quote nor a quote for another order. Call this once; leave approval, export and sending to the person. Do not retry a purchase, resend anything or clean the destination to satisfy this requirement.',
  ].join('\n\n')
}
