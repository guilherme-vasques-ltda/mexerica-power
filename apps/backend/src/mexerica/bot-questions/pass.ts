export const MAX_PASSES = 3
export const MAX_WAITING = 20

type WaitingReply =
  | {
      asker: string
      passes: number
      questionId?: string
      conversationId?: string
      askedAt?: number
    }
  | string[]
export type BotPass = { passes: number; waiting: WaitingReply[] }
export type StoredBotPass = BotPass & { turnKey?: string }

const replyAsker = (reply: WaitingReply) => (Array.isArray(reply) ? reply.at(-1) : reply.asker)
const replyId = (reply: WaitingReply) => (Array.isArray(reply) ? undefined : reply.questionId)
const replyKey = (reply: WaitingReply) => replyReceipt(reply, `legacy:${replyAsker(reply)}`)
const replyAge = (reply: WaitingReply) => (Array.isArray(reply) ? -1 : (reply.askedAt ?? -1))

export function replyReceipt(reply: WaitingReply, messageId: string) {
  const id = replyId(reply)

  return id ? `question:${id}` : `message:${messageId}`
}

export function nextPass(
  current: BotPass | undefined,
  sender: string,
  target: string,
  targetConversationId = target,
) {
  const passes = current?.passes ?? 0

  if (sender === target)
    return { pass: { passes, waiting: [] }, question: false as const, replies: [] }
  const candidates = (current?.waiting ?? [])
    .filter((reply) => replyAsker(reply) === target)
    .sort(
      (left, right) =>
        replyAge(left) - replyAge(right) || replyKey(left).localeCompare(replyKey(right)),
    )
  const chosen =
    candidates.find(
      (reply) => !Array.isArray(reply) && reply.conversationId === targetConversationId,
    ) ?? candidates[0]

  if (chosen) {
    const replies = candidates.filter((reply) => replyKey(reply) === replyKey(chosen))

    return {
      pass: {
        // A late answer keeps the depth of the question, even on a shallower turn.
        passes: Math.max(
          passes,
          ...replies.map((reply) => (Array.isArray(reply) ? MAX_PASSES : reply.passes)),
        ),
        waiting: [],
      },
      question: false as const,
      replies,
    }
  }
  if (passes >= MAX_PASSES) return undefined

  return { pass: { passes: passes + 1, waiting: [] }, question: true as const }
}

export function mergePasses(passes: BotPass[]): BotPass | undefined {
  if (!passes.length) return undefined
  const waiting = new Map<string, WaitingReply>()

  for (const pass of passes) {
    for (const stack of pass.waiting ?? []) {
      const key = replyReceipt(stack, JSON.stringify(stack))

      if (!waiting.has(key)) waiting.set(key, stack)
      if (waiting.size === MAX_WAITING) break
    }
    if (waiting.size === MAX_WAITING) break
  }

  return {
    passes: Math.max(...passes.map((pass) => pass.passes)),
    waiting: [...waiting.values()],
  }
}

const validCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_PASSES

function validReply(reply: unknown): reply is WaitingReply {
  if (Array.isArray(reply)) return reply.every((id) => typeof id === 'string')

  return (
    !!reply &&
    typeof reply === 'object' &&
    'asker' in reply &&
    typeof reply.asker === 'string' &&
    'passes' in reply &&
    validCount(reply.passes) &&
    (!('questionId' in reply) ||
      (typeof reply.questionId === 'string' &&
        reply.questionId.length > 0 &&
        'conversationId' in reply &&
        typeof reply.conversationId === 'string' &&
        'askedAt' in reply &&
        Number.isSafeInteger(reply.askedAt)))
  )
}

export function keptBotPass(metadata: { source?: string; botPass?: unknown }, countOnly = false) {
  if (
    metadata.source !== 'agent.thread' ||
    !metadata.botPass ||
    typeof metadata.botPass !== 'object'
  )
    return {}
  const { passes, waiting } = metadata.botPass as Partial<BotPass>

  if (!validCount(passes)) return {}
  if (countOnly) return { botPass: { passes, waiting: [] } }
  if (waiting !== undefined && (!Array.isArray(waiting) || !waiting.every(validReply))) return {}

  return {
    botPass: {
      passes,
      waiting: (waiting ?? []).slice(0, MAX_WAITING).map((reply) =>
        Array.isArray(reply)
          ? reply
          : {
              asker: reply.asker,
              passes: reply.passes,
              ...(reply.questionId
                ? {
                    questionId: reply.questionId,
                    conversationId: reply.conversationId,
                    askedAt: reply.askedAt,
                  }
                : {}),
            },
      ),
    },
  }
}
