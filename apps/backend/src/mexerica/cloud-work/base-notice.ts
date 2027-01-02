// What a person is told when their base computer could not be turned on in time to keep its disk: a
// push, and a message in the last Task that ran there, which stays when the phone is away.
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { systemSender } from '@/lib/agent/message-metadata'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, pushTemplate } from '../push-copy'

import { baseWork } from './base-work'
import { cloudDeviceId } from './device'

export type BaseAtRisk = {
  userId: string
  teamId: string
  /** The same for every try of one notice, so a try cut short is not said twice. */
  key: string
}

/** With no Task there, nothing was ever done on it, and the app's own screen says it. */
export async function tellBaseAtRisk({ userId, teamId, key }: BaseAtRisk): Promise<void> {
  const deviceId = cloudDeviceId({ workId: baseWork(userId), teamId, userId })
  const conversation = await agentConversations().findOne(
    { userId, teamId, ...onDevice(userId, deviceId) },
    { sort: { lastActiveAt: -1 } },
  )

  if (!conversation) return
  const { sessionId } = conversation
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudBaseAtRiskTitle')
  const body = pushTemplate(language, 'cloudBaseAtRiskBody')
  const message = {
    id: `cloud-base-${key}`,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text: body }],
    metadata: systemSender('nuphos', 'Nuphos'),
  }

  if (!(await appendConversationMessages({ sessionId, userId, teamId, messages: [message] })))
    throw new Error('The notice could not be kept in the conversation')
  notifyNudge([userId], { kind: 'routine', sessionId, teamId, title, body })
}
