import { createHash, randomUUID } from 'node:crypto'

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

  if ((priorResponses && priorResponses.key !== responses?.key) || (legacy && responses))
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
          ? { ...responses, messages: reply.history, checkpoint: reply.checkpoint }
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
  const authority = createHash('sha256')
    .update(
      JSON.stringify([
        account,
        revision,
        conversation,
        model,
        baseUrl,
        access?.team,
        access?.chat,
        systemPrompt,
        tools.map(({ name, description, parameters }) => [name, description, parameters]),
      ]),
    )
    .digest('hex')

  return previous?.authority === authority
    ? previous
    : { authority, key: randomUUID(), messages: [] }
}

type UsageField =
  | 'inputTokens'
  | 'outputTokens'
  | 'totalTokens'
  | 'cacheReadTokens'
  | 'cacheWriteTokens'
  | 'reasoningTokens'

export function turnUsage(operations: readonly unknown[]) {
  if (!operations.length) return
  const total = (name: UsageField) => {
    let sum = 0

    for (const operation of operations) {
      if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return
      const value = (operation as Partial<Record<UsageField, unknown>>)[name]

      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return
      sum += value
    }

    return Number.isSafeInteger(sum) ? sum : undefined
  }
  const inputTokens = total('inputTokens')
  const outputTokens = total('outputTokens')
  const totalTokens = total('totalTokens')
  const cacheReadTokens = total('cacheReadTokens')
  const cacheWriteTokens = total('cacheWriteTokens')
  const reasoningTokens = total('reasoningTokens')
  const usage = {
    ...(inputTokens !== undefined && { inputTokens }),
    ...(outputTokens !== undefined && { outputTokens }),
    ...(totalTokens !== undefined && { totalTokens }),
    ...((cacheReadTokens !== undefined || cacheWriteTokens !== undefined) && {
      inputTokenDetails: {
        ...(cacheReadTokens !== undefined && { cacheReadTokens }),
        ...(cacheWriteTokens !== undefined && { cacheWriteTokens }),
      },
    }),
    ...(reasoningTokens !== undefined && { outputTokenDetails: { reasoningTokens } }),
  }

  return Object.keys(usage).length ? usage : undefined
}
