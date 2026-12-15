import { createHash, randomBytes } from 'node:crypto'

import type { Collection } from 'mongodb'

export type DiscoveryAudience = {
  teamId: string
  sessionId: string
  actorId: string
  turnId: string
  executionId: string
}

export type PresentationRecord = {
  _id: string
  teamId: string
  userId: string
  audienceKey: string
  waitId: string
  binding: string
  expiresAt: Date
}

type DecisionSender = {
  audience: DiscoveryAudience
  channel: 'chat-v1' | 'legacy-chat' | 'voice' | 'by-ref'
}

type PresentationAnswer = {
  version?: unknown
  nonce?: unknown
  waitId?: unknown
  option?: unknown
}

type Store = Pick<Collection<PresentationRecord>, 'insertOne' | 'findOneAndDelete'>
type ServerContext = {
  chatV1Enabled: (audience: DiscoveryAudience) => Promise<boolean>
  now?: () => number
}

const TTL_MS = 120_000
const NONCE = /^[0-9a-f]{64}$/
const WRITE = { writeConcern: { w: 'majority' as const } }

export const audienceKey = ({
  teamId,
  sessionId,
  actorId,
  turnId,
  executionId,
}: DiscoveryAudience) => JSON.stringify([teamId, sessionId, actorId, turnId, executionId])

const digest = (nonce: string) => createHash('sha256').update(nonce).digest('hex')

export function createPresentationProofs(
  store: Store,
  { chatV1Enabled, now = Date.now }: ServerContext,
) {
  return {
    async issue(audience: DiscoveryAudience, waitId: string, binding: string) {
      if (!(await chatV1Enabled(audience))) return
      const nonce = randomBytes(32).toString('hex')

      await store.insertOne(
        {
          _id: digest(nonce),
          teamId: audience.teamId,
          userId: audience.actorId,
          audienceKey: audienceKey(audience),
          waitId,
          binding,
          expiresAt: new Date(now() + TTL_MS),
        },
        WRITE,
      )

      return { version: 1, nonce } as const
    },
    async consume(sender: DecisionSender, answer: PresentationAnswer, binding: string) {
      const { nonce, option, waitId, version } = answer

      if (
        sender.channel !== 'chat-v1' ||
        version !== 1 ||
        typeof nonce !== 'string' ||
        !NONCE.test(nonce) ||
        typeof waitId !== 'string' ||
        nonce === waitId ||
        (option !== 'allow' && option !== 'reject')
      )
        return
      if (!(await chatV1Enabled(sender.audience))) return

      const consumed = await store.findOneAndDelete(
        {
          _id: digest(nonce),
          teamId: sender.audience.teamId,
          userId: sender.audience.actorId,
          audienceKey: audienceKey(sender.audience),
          waitId,
          binding,
          expiresAt: { $gt: new Date(now()) },
        },
        WRITE,
      )

      return consumed ? option : undefined
    },
  }
}
