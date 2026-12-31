import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { users } from '@/lib/identity/shared'

import { buildLegalConsentStatus } from '../legal-consent/store'

import { ownerText } from './personal-message'

import type { Owner } from './settings'

const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .match(/[\p{L}\p{M}]+/gu) ?? []

/** An Agent writes the search, so a word the person did not send may come from what it read. */
export function onlyOwnWords(query: string, typed: readonly string[]) {
  const own = new Set(typed.flatMap(words))
  const asked = words(query)

  return asked.length > 0 && asked.every((word) => own.has(word))
}

/** Whether a search may go to the provider of the memory model, which the person did not pick for this chat. */
export async function searchMayLeave({ userId, teamId }: Owner, sessionId: string, query: string) {
  if (!ObjectId.isValid(userId)) return false
  const [conversation, person, rows] = await Promise.all([
    agentConversations().findOne(
      { sessionId, userId, teamId },
      { projection: { mexericaChromeReadAt: 1 } },
    ),
    users().findOne(
      { _id: new ObjectId(userId) },
      { projection: { aiConsent: 1, legalConsent: 1 } },
    ),
    agentMessages()
      .find({ userId, sessionId, role: 'user' })
      .sort({ index: -1 })
      .limit(20)
      .toArray(),
  ])

  if (!conversation || conversation.mexericaChromeReadAt) return false
  if (!person || person.aiConsent?.accepted === false) return false
  // The Privacy Policy that names who receives the phrase comes first, in any app.
  if (!buildLegalConsentStatus(person.legalConsent).privacy.accepted) return false

  return onlyOwnWords(
    query,
    rows.flatMap((row) => ownerText(row, userId) ?? []),
  )
}
