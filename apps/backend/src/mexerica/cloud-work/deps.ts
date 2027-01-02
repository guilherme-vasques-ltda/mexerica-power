// What starting, watching and stopping a cloud computer needs from the rest of the server.
import { setTimeout as sleep } from 'node:timers/promises'

import { config } from '@/config'
import { CLI_INSTALL_COMMAND, downloadEnv } from '@/lib/agent/devices/box-instabox-client'
import { hashDeviceSecret, issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { computerWaitEnded } from '@/lib/agent/session-released'
import { logError } from '@/lib/observability'
import { computerPublicKey } from '@/lib/vault-computer'

import { cloudMachineLifecycleDeps } from '../box-drivers/lifecycle'
import { heldWork } from '../box-idle/work'
import { piOn } from '../engine/pi-switch'
import { offersMexericaAi } from '../pi-mexerica-ai'

import { sessionsOnBase } from './base'
import { isBase } from './base-work'
import { tellBaseAtRisk } from './base-notice'
import { endSessions, workDelivered } from './delivered'
import { tellEnding } from './ending-notice'
import { askedByItsPerson } from './keys-offer'
import { openStage } from './stage'

import type { CloudWorkOwner } from './computer'
import type { BaseAtRisk } from './base-notice'
import type { EndingTask } from './ending-notice'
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
  /** Whether Pi runs for the team and answers the person by Mexerica AI, with no sign-in there. */
  hasAi: (userId: string, teamId: string) => Promise<boolean>
  setup: () => HostStart
  /** A token that joins one computer, and the id it can be revoked by. */
  issueToken: (userId: string, cloudMachineId: string) => Promise<{ token: string; ref: string }>
  /** When the computer was last used; undefined until it is connected and lists its Pi. */
  usedAt: (userId: string, deviceId: string) => Promise<number | undefined>
  /** Forgets its connection, so the next message starts it instead of trusting that one. */
  forget: (userId: string, deviceId: string) => Promise<void>
  /** Whether a reply, a queued message or an approval needs it; with `since`, also one begun after. */
  busy: (userId: string, deviceId: string, since?: Date) => Promise<boolean>
  /** Whether all the work on it is done and handed over: nothing asked, waiting or running. */
  delivered: (userId: string, deviceId: string) => Promise<boolean>
  /** The agent's sessions go with the machine; the next message opens one from the history. */
  endSessions: (userId: string, deviceId: string) => Promise<void>
  openStage: typeof openStage
  /** Whether all that waits for it was written by its person, signed in to an app. */
  askedByItsPerson: (owner: CloudWorkOwner) => Promise<boolean>
  /** Has the computer make its own key pair, and answers the public one. */
  makeKey: (userId: string, teamId: string, deviceId: string) => Promise<string>
  /** The computer is there: what waits for it goes now, not at the queue's next look. */
  arrived: (owner: CloudWorkOwner) => void
  /** Tells the person the computer of this Task goes in a day, with what is only there. */
  tellEnding: (task: EndingTask) => Promise<void>
  /** Tells the person the files of their base may be lost, as it could not be turned on in time. */
  tellBaseAtRisk: (risk: BaseAtRisk) => Promise<void>
  wait: (ms: number) => Promise<unknown>
  now: () => Date
}

/** A new computer installs for up to nine minutes before it joins. */
const JOIN_TOKEN_TTL_SEC = 30 * 60

/** The hours a team may use this month. Its plan will answer here; now the server lists teams. */
export const entitledHours = async (teamId: string): Promise<number> =>
  config.mexericaCloudWork.provider?.teamHours.get(teamId) ?? 0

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
  hasAi: async (userId: string, teamId: string) => piOn(teamId) && (await offersMexericaAi(userId)),
  now: () => new Date(),
}

export const cloudWorkDeps = (): CloudWorkDeps => ({
  ...cloudWorkAvailabilityDeps,
  lifecycle: cloudMachineLifecycleDeps(),
  size: () => config.mexericaCloudWork.provider?.size ?? 'default',
  setup: () => ({ command: CLI_INSTALL_COMMAND, envs: downloadEnv() }),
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

    return presence?.status?.agents.pi ? (presence.usedAt ?? 0) : undefined
  },
  forget: async (userId, deviceId) => {
    const presence = await runtimePresenceStore().get(userId, deviceId)

    if (presence) await runtimePresenceStore().clear(userId, deviceId, presence.conn)
  },
  busy: async (userId, deviceId, since) => {
    const device = await getAgentDevice(userId, deviceId)

    return device ? (await heldWork(device, since)) !== undefined : false
  },
  delivered: workDelivered,
  endSessions,
  openStage,
  askedByItsPerson,
  makeKey: computerPublicKey,
  arrived: (owner) => {
    const { userId, workId } = owner

    if (!isBase(owner)) {
      computerWaitEnded(userId, workId)

      return
    }
    sessionsOnBase(owner).then(
      (ids) => {
        for (const id of ids) computerWaitEnded(userId, id)
      },
      // Each of them still looks again by itself.
      (error: unknown) => {
        logError('mexerica.cloud_work.base_arrived_failed', error, { user_id: userId })
      },
    )
  },
  tellEnding,
  tellBaseAtRisk,
  wait: (ms) => sleep(ms),
})
