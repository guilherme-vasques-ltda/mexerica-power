// The card that asks a person to give their project's keys to one cloud computer. An app that holds
// their Vault gives them; on any other, its only answer is to go on without.
import { agentConversations } from '@/lib/agent/db/shared'
import { closeInputRequestsWhere } from '@/lib/agent/db/closed-input-requests'
import { addInputRequest } from '@/lib/agent/db/pending-decision'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, pushTemplate } from '../push-copy'

import { KEYS_CARD } from './ending-card'

import type { CloudMachine } from '../box-drivers/machines'

export type CloudKeysAsk = {
  cloudMachineId: string
  /** Of this asking: a yes to an earlier one is refused. */
  askedAt: string
  /** X25519, base64: the computer's own key. */
  publicKey: string
  projectId: string
  projectName: string
  taskTitle: string
  items: { id: string; name: string; updatedAt: string }[]
}

const cardId = (row: CloudMachine) => `${KEYS_CARD}${row._id}-${String(row.keys?.at.getTime())}`

/** Shown once per asking; throws unless it is kept, so the work never waits for nothing. */
export async function showKeysCard(row: CloudMachine, projectName: string): Promise<void> {
  const { keys, workId, userId, teamId } = row

  if (!keys || !workId) return
  const id = cardId(row)
  const task = await agentConversations().findOne({ sessionId: workId, teamId, userId })

  if (!task) throw new Error('The work has no conversation to ask in')
  if (task.inputRequests?.some((request) => request.id === id)) return
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudKeysTitle')
  const body = pushTemplate(language, 'cloudKeysBody')

  await closeKeysCards(workId)
  await addInputRequest(workId, userId, {
    id,
    category: 'risk_tradeoff',
    question: title,
    body,
    options: [pushTemplate(language, 'cloudKeysWithout')],
    cloudKeys: {
      cloudMachineId: row._id,
      askedAt: keys.at.toISOString(),
      publicKey: keys.publicKey,
      projectId: keys.projectId,
      projectName,
      taskTitle: task.title,
      items: keys.items.map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString() })),
    },
    askedAt: new Date(),
  })
  if (!(await agentConversations().findOne({ sessionId: workId, 'inputRequests.id': id })))
    throw new Error('The question about the keys could not be kept')
  notifyNudge([userId], { kind: 'routine', sessionId: workId, teamId, title, body })
}

export const closeKeysCards = (sessionId: string) =>
  closeInputRequestsWhere(
    { sessionId, 'inputRequests.id': { $regex: `^${KEYS_CARD}` } },
    ({ id }) => id.startsWith(KEYS_CARD),
    'withdrawn',
  )
