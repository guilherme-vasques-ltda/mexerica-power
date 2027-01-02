// What a person is told when their base computer could not be turned on in time to keep its disk: a
// push, and a message that stays when the phone is away: in the last Task that runs there, or in
// the person's last one when none does any more, since what those left is still on it.
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { systemSender } from '@/lib/agent/message-metadata'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import { baseWork } from './base-work'
import { cloudDeviceId } from './device'

export type BaseAtRisk = {
  userId: string
  teamId: string
  /** From then on the provider no longer promises its disk. */
  from: Date
  /** The same for every try of one notice, so a try cut short is not said twice. */
  key: string
}

/** Throws unless the message is kept, so it is tried again; the push is only on top of it. */
export async function tellBaseAtRisk({ userId, teamId, from, key }: BaseAtRisk): Promise<void> {
  const deviceId = cloudDeviceId({ workId: baseWork(userId), teamId, userId })
  const last = (there: object) =>
    agentConversations().findOne({ userId, teamId, ...there }, { sort: { lastActiveAt: -1 } })
  const conversation = (await last(onDevice(userId, deviceId))) ?? (await last({}))

  if (!conversation) throw new Error('The person has no conversation to be told in')
  const { sessionId } = conversation
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudBaseAtRiskTitle')
  const body = fillTemplate(pushTemplate(language, 'cloudBaseAtRiskBody'), {
    date: new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(from),
  })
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
