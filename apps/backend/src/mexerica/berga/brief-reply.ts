// Written replies are scoped to one visible, optional notice. Nothing here can authorize an action.
import { createHash, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { notFound } from './brief-digest'
import { EMPTY_LEARNING, answersFor, confirmDecline } from './brief-learning'
import { changeLearning, liveRules } from './brief-learning-store'
import { MINUTE } from './brief-policy'
import { noticeReplyIntent } from './brief-reply-words'
import { briefPreferences, briefSignals } from './brief-store'

import type { BriefLearning, BriefReplyProof } from './brief-learning'
import type { BriefScope } from './brief-store'
import type { BriefDeps, LearnedRule, Listed, NoticeReply } from './brief-types'
import type { SupportedLanguage } from '@/mexerica/error-copy'

const PROOF_MINUTES = 15
const MAX_PENDING = 20

type ReplyCard = Listed & { kind: LearnedRule['kind']; ruleKey: string }
type ReplyContext = {
  scope: BriefScope
  now: Date
  readCard: () => Promise<Listed | undefined>
  deps: Pick<BriefDeps, 'ruleTriggers' | 'ownSessions'>
}

export function canReplyTo(card: Listed): card is ReplyCard {
  return (
    Boolean(card.ruleKey) &&
    !card.dismissed &&
    !card.critical &&
    (card.kind === 'mail' || card.kind === 'meeting' || card.kind === 'git_recovered') &&
    answersFor(card.kind).includes('never')
  )
}

export function noticeReplyRevision(card: ReplyCard) {
  return createHash('sha256')
    .update(JSON.stringify([card.id, card.subject, card.ruleKey, card.sessionId]))
    .digest('hex')
}

async function checkedCard({ scope, deps, readCard }: ReplyContext, id: string) {
  const card = await readCard()

  if (!card || card.id !== id || !canReplyTo(card)) throw notFound()
  if (card.sessionId && !(await deps.ownSessions(scope, [card.sessionId])).has(card.sessionId))
    throw notFound()

  return card
}

async function checkedOffer(context: ReplyContext, id: string, learning: BriefLearning) {
  const card = await checkedCard(context, id)
  const key = card.ruleKey
  // The current source is authoritative for the subject shown at confirmation.
  const marker = { key, answer: 'never' as const, at: context.now }
  const live = await liveRules(context.scope, [...learning.rules, marker], context.deps)
  const topic = live.pop()

  if (
    !topic ||
    topic.key !== key ||
    live.some((rule) => rule.key === key && rule.answer === 'never')
  )
    throw notFound()

  const name = topic.name
  const subject = { kind: card.kind, ...(name ? { name } : {}) }
  const binding = createHash('sha256')
    .update(JSON.stringify([noticeReplyRevision(card), name]))
    .digest('hex')

  return { card, key, binding, subject, rules: live.map(({ name: _name, ...rule }) => rule) }
}

const activeProofs = (learning: BriefLearning, now: Date): BriefReplyProof[] =>
  (learning.replyProofs ?? []).filter((proof) => proof.expiresAt > now)

export async function replyToNotice(
  context: ReplyContext,
  { id, revision, text }: { id: string; revision: string; text: string },
  language: SupportedLanguage | null,
): Promise<NoticeReply> {
  const { scope, now } = context
  const intent = noticeReplyIntent(text, language ?? 'en')

  if (intent === 'decline') {
    const token = randomUUID()
    const written = await changeLearning(scope, now, async (learning) => {
      const { card, key, binding, subject } = await checkedOffer(context, id, learning)

      if (noticeReplyRevision(card) !== revision) throw notFound()
      const proof = {
        token,
        cardId: id,
        key,
        binding,
        expiresAt: new Date(now.getTime() + PROOF_MINUTES * MINUTE),
      }
      const replyProofs = activeProofs(learning, now).filter((entry) => entry.cardId !== id)

      return {
        ...learning,
        revision: learning.revision + 1,
        replyProofs: [...replyProofs, proof].slice(-MAX_PENDING),
        subject,
      }
    })

    return { status: 'confirm', token, subject: written.subject }
  }

  const doc = await briefPreferences().findOne(scope)
  const { card } = await checkedOffer(context, id, doc?.learning ?? EMPTY_LEARNING)

  if (noticeReplyRevision(card) !== revision) throw notFound()

  if (intent === 'unclear') return { status: 'unclear' }

  const result = await briefSignals().updateOne(
    { ...scope, _id: new ObjectId(card.id.split('.')[1]), expiresAt: { $gt: now } },
    { $addToSet: { dismissedIds: card.id } },
  )

  if (!result.matchedCount) throw notFound()

  return { status: 'postponed' }
}

export async function confirmNoticeReply(
  context: ReplyContext,
  { id, token, accept }: { id: string; token: string; accept: boolean },
): Promise<string | undefined> {
  const { scope, now } = context
  const next = await changeLearning(scope, now, async (learning) => {
    const proofs = activeProofs(learning, now)
    const proof = proofs.find((entry) => entry.token === token && entry.cardId === id)

    if (!proof) throw notFound()
    if (!accept)
      return {
        ...learning,
        revision: learning.revision + 1,
        replyProofs: proofs.filter((entry) => entry !== proof),
      }

    const { key, binding, rules } = await checkedOffer(context, id, learning)

    if (key !== proof.key || binding !== proof.binding) throw notFound()

    return confirmDecline(
      { ...learning, rules, replyProofs: proofs.filter((entry) => entry.key !== key) },
      key,
      now,
    )
  })

  return 'created' in next ? next.created : undefined
}
