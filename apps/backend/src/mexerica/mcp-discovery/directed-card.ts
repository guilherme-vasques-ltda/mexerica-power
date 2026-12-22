import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'

type Actor = { teamId: string; sessionId: string; actorId: string; signInId?: string }
type SignedInActor = Actor & { signInId: string }

export type CatalogApprovalCard = {
  version: 1
  nonce: string
  waitId: string
  server: string
  tool: string
  arguments: object
  afterRead: boolean
  externalRead?: boolean
  ordinary?: boolean
  /** Why the tool deserves attention; absent when nothing was noticed, never a sign it is safe. */
  risk?: ToolRisk
}

type Choice = 'allow' | 'reject'
type Answer = { version?: unknown; nonce?: unknown; waitId?: unknown; option?: unknown }
type ApprovedAnswer = { version: 1; nonce: string; waitId: string; option: Choice }
type Pending = {
  card: CatalogApprovalCard
  finish: (option: Choice | undefined) => void
  consume: (answer: ApprovedAnswer) => Promise<Choice | 'stale' | undefined>
}

const TIMEOUT_MS = 120_000
const MAX_PENDING = 128
const keyOf = (actor: Actor) =>
  actor.signInId && JSON.stringify([actor.teamId, actor.sessionId, actor.actorId, actor.signInId])

export function createDirectedCards() {
  const cards = new Map<string, Pending>()

  return {
    present(
      actor: SignedInActor,
      card: CatalogApprovalCard,
      consume: Pending['consume'],
      signal?: AbortSignal,
    ) {
      const key = keyOf(actor)

      if (!key || cards.has(key) || cards.size >= MAX_PENDING || signal?.aborted)
        return { result: Promise.resolve(undefined), cancel() {} }
      const { promise, resolve } = Promise.withResolvers<Choice | undefined>()
      const cancel = () => finish(undefined)
      const finish = (option: Choice | undefined) => {
        if (cards.get(key) !== pending) return
        cards.delete(key)
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        resolve(option)
      }
      const pending = { card: structuredClone(card), consume, finish }
      const timer = setTimeout(cancel, TIMEOUT_MS)

      cards.set(key, pending)
      signal?.addEventListener('abort', cancel, { once: true })

      return { result: promise, cancel }
    },
    read(actor: Actor) {
      const key = keyOf(actor)
      const pending = key && cards.get(key)

      return pending ? structuredClone(pending.card) : undefined
    },
    async answer(actor: Actor, answer: Answer) {
      const key = keyOf(actor)
      const pending = key && cards.get(key)
      const { version, nonce, waitId, option } = answer

      if (
        !pending ||
        version !== 1 ||
        nonce !== pending.card.nonce ||
        waitId !== pending.card.waitId ||
        (option !== 'allow' && option !== 'reject')
      )
        return false
      const consumed = await pending.consume({ version, nonce, waitId, option })

      if (consumed === 'stale') pending.finish(undefined)
      if (consumed !== option || cards.get(key) !== pending) return false
      pending.finish(consumed)

      return true
    },
  }
}
