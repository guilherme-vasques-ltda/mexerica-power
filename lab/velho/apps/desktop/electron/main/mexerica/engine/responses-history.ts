import { createHash, randomUUID } from 'node:crypto'

import { turnUsage } from './responses-turn-usage.ts'

import type { EngineTool, Turn } from './turn.ts'

type Scope = {
  account: string
  revision: string
  conversation: string
  model: string
  baseUrl: string
  systemPrompt?: string
  tools: readonly { name: string; description: string; parameters: Record<string, unknown> }[]
  access?: { team: string; chat: string }
}

export type ResponsesHistory = {
  authority: string
  transcriptAuthority: string
  key: string
  messages: unknown[]
  checkpoint?: unknown
}

type Histories = Map<string, unknown[] | ResponsesHistory>
type Connection = { protocol: string; model: string; baseUrl: string }
type Reply = { history: unknown[]; checkpoint?: unknown; operations?: unknown[] }
type HistoryScope = {
  account: string
  binding: { revision: string }
  connection: Connection
  session: { histories: Histories }
}

export function turnHistory(
  { account, binding: { revision }, connection, session: { histories } }: HistoryScope,
  turn: Turn,
  tools: readonly EngineTool[],
) {
  const id = JSON.stringify([revision, turn.conversation])
  const previous = histories.get(id)
  const legacy = Array.isArray(previous) ? previous : undefined
  const priorResponses = Array.isArray(previous) ? undefined : previous
  const responses =
    connection.protocol === 'openai-responses'
      ? responsesHistory(
          {
            account,
            revision,
            model: connection.model,
            baseUrl: connection.baseUrl,
            conversation: turn.conversation,
            systemPrompt: turn.systemPrompt,
            access: turn.access,
            tools,
          },
          priorResponses,
        )
      : undefined

  if (
    (priorResponses && priorResponses.transcriptAuthority !== responses?.transcriptAuthority) ||
    (legacy && responses)
  )
    histories.delete(id)

  return {
    id,
    launch: {
      history: responses ? responses.messages : legacy,
      responses: responses && { key: responses.key, checkpoint: responses.checkpoint },
    },
    finish(reply: Reply) {
      histories.set(
        id,
        responses
          ? {
              ...responses,
              messages: reply.history,
              checkpoint: turn.attachments ? responses.checkpoint : reply.checkpoint,
            }
          : reply.history,
      )

      return responses && reply.operations ? turnUsage(reply.operations) : undefined
    },
  }
}

export function responsesHistory(
  { account, revision, conversation, model, baseUrl, systemPrompt, tools, access }: Scope,
  previous?: ResponsesHistory,
): ResponsesHistory {
  const transcriptAuthority = createHash('sha256')
    .update(
      JSON.stringify([
        account,
        revision,
        conversation,
        baseUrl,
        access?.team,
        access?.chat,
        systemPrompt,
        tools.map(({ name, description, parameters }) => [name, description, parameters]),
      ]),
    )
    .digest('hex')
  const authority = createHash('sha256')
    .update(JSON.stringify([transcriptAuthority, model]))
    .digest('hex')

  return previous?.authority === authority
    ? previous
    : {
        authority,
        transcriptAuthority,
        key: randomUUID(),
        messages: previous?.transcriptAuthority === transcriptAuthority ? previous.messages : [],
      }
}
