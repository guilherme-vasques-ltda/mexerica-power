// What starting, watching and stopping a cloud computer needs from the rest of the server.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { config } from '@/config'
import { agentConversations, appendConversationMessages } from '@/lib/agent/db'
import { BOX_INSTALL_COMMAND, downloadEnv } from '@/lib/agent/devices/box-instabox-client'
import { hashDeviceSecret, issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { systemSender } from '@/lib/agent/message-metadata'
import { notifyNudge } from '@/lib/push/notify-entry'

import { cloudMachineLifecycleDeps } from '../box-drivers/lifecycle'
import { heldWork } from '../box-idle/work'
import { offersMexericaAi } from '../pi-mexerica-ai'
import { accountLanguage, fillTemplate, pushTemplate } from '../push-copy'

import type { CloudMachineLifecycleDeps } from '../box-drivers/lifecycle'
import type { HostStart } from '../box-drivers/types'
import type { SpanLimits } from './spans'

export type CloudWorkDeps = {
  lifecycle: CloudMachineLifecycleDeps
  size: () => string
  /** What the team may use now; null while cloud computers are off, which also stops those on. */
  limits: (teamId: string, now: Date) => Promise<SpanLimits | null>
  /** Whether the person is still in the team, and the team still there. */
  isMember: (userId: string, teamId: string) => Promise<boolean>
  /** Whether the person has an AI the cloud computer can answer with, without a sign-in there. */
  hasAi: (userId: string) => Promise<boolean>
  setup: () => HostStart
  /** A token that joins one computer, and the id it can be revoked by. */
  issueToken: (userId: string, cloudMachineId: string) => Promise<{ token: string; ref: string }>
  /** When the connected computer was last used; undefined while it is not connected. */
  usedAt: (userId: string, deviceId: string) => Promise<number | undefined>
  /** Forgets its connection, so the next message starts it instead of trusting that one. */
  forget: (userId: string, deviceId: string) => Promise<void>
  /** Whether a reply, a queued message or an approval needs it; with `since`, also one begun after. */
  busy: (userId: string, deviceId: string, since?: Date) => Promise<boolean>
  /** Tells the person the computer of this Task goes in a day, with what is only there. */
  tellEnding: (task: EndingTask) => Promise<void>
  wait: (ms: number) => Promise<unknown>
  now: () => Date
}

/** A new computer installs for up to nine minutes before it joins. */
const JOIN_TOKEN_TTL_SEC = 30 * 60

/** The hours a team may use this month. Its plan will answer here; now the server lists teams. */
export const entitledHours = async (teamId: string): Promise<number> =>
  config.mexericaCloudWork.provider?.teamHours.get(teamId) ?? 0

type EndingTask = { userId: string; teamId: string; sessionId: string; name: string }

/** Kept in the Task's conversation, where it is found with the phone silenced or away; then pushed. */
export async function tellEnding({ userId, teamId, sessionId, name }: EndingTask): Promise<void> {
  const language = await accountLanguage(userId)
  const title = pushTemplate(language, 'cloudComputerEndingTitle')
  const body = fillTemplate(pushTemplate(language, 'cloudComputerEndingBody'), { name })
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1, teamId: 1 } },
  )
  const kept =
    conversation?.teamId === teamId &&
    (await appendConversationMessages({
      sessionId,
      userId: conversation.userId,
      teamId,
      messages: [
        {
          id: `cloud-ending-${randomUUID()}`,
          role: 'user',
          parts: [{ type: 'text', text: body }],
          metadata: systemSender('nuphos', 'Nuphos'),
        },
      ],
    }))

  if (!kept) throw new Error('The notice could not be kept in the conversation')
  notifyNudge([userId], { kind: 'routine', sessionId, teamId, title, body })
}

async function limits(teamId: string): Promise<SpanLimits | null> {
  const { enabled, provider } = config.mexericaCloudWork

  if (!enabled) return null
  const { maxRunning, microsPerHour, dailyMicros } = provider

  return {
    teamSeconds: (await entitledHours(teamId)) * 3_600,
    maxRunning,
    microsPerHour,
    dailyMicros,
  }
}

export const cloudWorkAvailabilityDeps = {
  limits,
  isMember: isActiveTeamMember,
  hasAi: offersMexericaAi,
  now: () => new Date(),
}

export const cloudWorkDeps = (): CloudWorkDeps => ({
  ...cloudWorkAvailabilityDeps,
  lifecycle: cloudMachineLifecycleDeps(),
  size: () => config.mexericaCloudWork.provider?.size ?? 'default',
  setup: () => ({ command: BOX_INSTALL_COMMAND, envs: downloadEnv() }),
  issueToken: async (userId, cloudMachineId) => {
    const { token } = await issueDeviceJoinToken(userId, {
      label: 'Mexerica Cloud',
      expiresInSec: JOIN_TOKEN_TTL_SEC,
      cloudMachineId,
    })

    return { token, ref: hashDeviceSecret(token) }
  },
  usedAt: async (userId, deviceId) => {
    const presence = await runtimePresenceStore().get(userId, deviceId)

    return presence ? (presence.usedAt ?? 0) : undefined
  },
  forget: async (userId, deviceId) => {
    const presence = await runtimePresenceStore().get(userId, deviceId)

    if (presence) await runtimePresenceStore().clear(userId, deviceId, presence.conn)
  },
  busy: async (userId, deviceId, since) => {
    const device = await getAgentDevice(userId, deviceId)

    return device ? (await heldWork(device, since)) !== undefined : false
  },
  tellEnding,
  wait: (ms) => sleep(ms),
})
