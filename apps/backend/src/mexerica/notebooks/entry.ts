import { z } from 'zod'

import type { Decision, DecisionSnapshot } from '@/mexerica/projects/decision'
import type { HybridVector } from '@/mexerica/memory-hybrid/rank'
import type { DeadlineCheck } from '@/mexerica/projects/agreements/service'
import type { Grant } from './access'

export const inputSchema = z
  .object({
    kind: z.enum(['note', 'decision', 'summary', 'deadline', 'responsibility', 'pending']),
    text: z.string().trim().min(1).max(2000),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
export type Input = z.infer<typeof inputSchema>

export type NotebookEntry = Pick<
  Grant,
  'teamId' | 'target' | 'readers' | 'invited' | 'publicEpoch' | 'source'
> & {
  _id: string
  conversationObjectId?: NonNullable<Grant['conversationObjectId']>
  authorId: string
  editorId?: string
  origin: 'bot' | 'human'
  hashes: string[]
  words: string[]
  kind: Input['kind']
  text: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date | null
  forgottenAt: Date | null
  version: number
  purged?: boolean
  hybridVector?: HybridVector
  /** A project's notebook (MEP-501), read by the project; "me" is sealed by the author's device. */
  audience?: 'project' | 'me'
  projectId?: string
  deadlineCheck?: DeadlineCheck
  wikiOrigin?: import('../wiki-source').Origin
  contentRevision?: number
  revisionRecordedAtVersion?: number
  references?: { id: string; revision: number }[]
  sealed?: true
  decision?: Decision
  decisionSubject?: string
  decisionReason?: string
  decisionHistory?: DecisionSnapshot[]
  restoredFrom?: number
  /** Someone else's channel post the owner copied in: data, never the owner's words. */
  quote?: { sessionId: string; messageId: string }
} & Partial<Record<'ciphertext' | 'nonce' | 'keyId' | 'alg', string>>
