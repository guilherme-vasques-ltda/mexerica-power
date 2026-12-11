// The phone notice for a skill pack update, through the push devices, APNs and
// FCM senders the server already has. Opening it opens the app. An Android app
// from before skill packs reads the unknown `kind` as no chat and shows nothing.
import { logError, logEvent } from '@/lib/observability'
import { createPushAdmitter } from '@/lib/push/admit'
import { apnsCredentials, sendApns } from '@/lib/push/apns'
import { pushDeviceStore } from '@/lib/push/devices'
import { fcmProjectId, sendMessage } from '@/lib/push/fcm'
import { sendIos } from '@/lib/push/ios'
import { accountLanguage, fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import type { PushDeviceStore } from '@/lib/push/devices'
import type { FcmResponse } from '@/lib/push/fcm'
import type { IosSender } from '@/lib/push/ios'

export type SkillPackNotice = { teamId: string; title: string; count: number }

export type SkillPackPushDeps = IosSender & {
  devices: PushDeviceStore
  /** The saved language the notice is worded in (MEP-402). */
  language?: (userId: string) => Promise<string>
  now: () => number
  fcmProject: () => string | null
  sendFcm: (projectId: string, message: unknown) => Promise<FcmResponse>
}

const defaults: SkillPackPushDeps = {
  credentials: apnsCredentials,
  send: sendApns,
  devices: pushDeviceStore,
  now: Date.now,
  fcmProject: fcmProjectId,
  sendFcm: sendMessage,
  language: accountLanguage,
}

/** The Android app shows this `kind` as a skill pack notice. */
export const SKILL_PACK_PUSH_KIND = 'mexerica-skill-pack'

export function skillPackAlert(notice: SkillPackNotice, language: string | null = null) {
  return {
    title: pushTemplate(language, 'skillPackTitle'),
    body: fillTemplate(
      pushTemplate(language, notice.count === 1 ? 'skillPackBodyOne' : 'skillPackBodySome'),
      { title: notice.title, count: notice.count },
    ),
  }
}

export function skillPackFcmMessage(
  token: string,
  accountId: string,
  notice: SkillPackNotice,
  collapseId: string,
  language: string | null = null,
) {
  const alert = skillPackAlert(notice, language)

  return {
    message: {
      token,
      data: {
        accountId,
        kind: SKILL_PACK_PUSH_KIND,
        teamId: notice.teamId,
        collapseId,
        title: alert.title,
        body: alert.body,
        pack: notice.title,
        count: String(notice.count),
      },
      android: { priority: 'NORMAL', ttl: '86400s', collapse_key: collapseId },
    },
  }
}

export function createSkillPackPush(deps: SkillPackPushDeps = defaults) {
  const { admit } = createPushAdmitter(deps.now)

  return async (userId: string, notice: SkillPackNotice): Promise<void> => {
    const hasApns = Boolean(deps.credentials())
    const project = deps.fcmProject()

    if (!hasApns && !project) return
    const devices = await deps.devices.listForUser(userId)
    const ios = hasApns ? devices.filter((d) => d.platform === 'ios') : []
    const android = project
      ? devices.filter((d) => d.platform === 'android' && d.projectId === project)
      : []
    const key = `skill-pack:${notice.teamId}:${notice.title}`

    if (ios.length + android.length === 0 || !admit(userId, key)) return
    const language = (await deps.language?.(userId)) ?? null
    const iosDelivery = sendIos(
      deps,
      ios,
      {
        aps: { alert: skillPackAlert(notice, language), sound: 'default' },
        accountId: userId,
        teamId: notice.teamId,
      },
      key,
    )
    const androidDelivery = android.map(async (device) => {
      try {
        const result = await deps.sendFcm(
          project!,
          skillPackFcmMessage(device.token, userId, notice, key, language),
        )

        if (result.deadToken) await deps.devices.removeToken(device.token)
        else if (result.status !== 200)
          logEvent('warn', 'push.fcm.rejected', { status: result.status })
      } catch (error) {
        logError('push.fcm.send_failed', error, { kind: SKILL_PACK_PUSH_KIND })
      }
    })

    await Promise.all([iosDelivery, ...androidDelivery])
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
