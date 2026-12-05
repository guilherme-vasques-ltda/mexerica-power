// The phone notice for a skill pack update, through the push devices and APNs
// sender the server already has. iOS shows the alert and opening it opens the
// app. Android shows only the alerts its app knows, so it is not sent there yet.
import { logError } from '@/lib/observability'
import { createPushAdmitter } from '@/lib/push/admit'
import { apnsCredentials, sendApns } from '@/lib/push/apns'
import { pushDeviceStore } from '@/lib/push/devices'
import { sendIos } from '@/lib/push/ios'

import type { PushDeviceStore } from '@/lib/push/devices'
import type { IosSender } from '@/lib/push/ios'

export type SkillPackNotice = { teamId: string; title: string; count: number }

export type SkillPackPushDeps = IosSender & {
  devices: PushDeviceStore
  now: () => number
}

const defaults: SkillPackPushDeps = {
  credentials: apnsCredentials,
  send: sendApns,
  devices: pushDeviceStore,
  now: Date.now,
}

export function skillPackAlert(notice: SkillPackNotice) {
  return {
    title: 'Skill pack update available',
    body: `${notice.title}: ${String(notice.count)} skill${notice.count === 1 ? '' : 's'} can be updated. Open Skills to review the changes.`,
  }
}

export function createSkillPackPush(deps: SkillPackPushDeps = defaults) {
  const { admit } = createPushAdmitter(deps.now)

  return async (userId: string, notice: SkillPackNotice): Promise<void> => {
    if (!deps.credentials()) return
    const ios = (await deps.devices.listForUser(userId)).filter((d) => d.platform === 'ios')
    const key = `skill-pack:${notice.teamId}:${notice.title}`

    if (ios.length === 0 || !admit(userId, key)) return
    await sendIos(
      deps,
      ios,
      {
        aps: { alert: skillPackAlert(notice), sound: 'default' },
        accountId: userId,
        teamId: notice.teamId,
      },
      key,
    )
  }
}

let sender: ReturnType<typeof createSkillPackPush> | null = null

export async function pushSkillPackUpdate(userId: string, notice: SkillPackNotice): Promise<void> {
  sender ??= createSkillPackPush()
  try {
    await sender(userId, notice)
  } catch (error) {
    logError('mexerica.skill_packs.push_failed', error)
  }
}
