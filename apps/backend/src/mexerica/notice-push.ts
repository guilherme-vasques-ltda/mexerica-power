// A phone notice that is not a chat message, through the push devices, APNs and FCM senders the
// server already has. Opening it opens the app. An Android app that does not know the `kind`
// reads it as no chat and shows nothing.
import { logEvent } from '@/lib/observability'
import { createPushAdmitter } from '@/lib/push/admit'
import { apnsCredentials, sendApns } from '@/lib/push/apns'
import { pushDeviceStore } from '@/lib/push/devices'
import { fcmProjectId, sendMessage } from '@/lib/push/fcm'
import { sendIos } from '@/lib/push/ios'
import { accountLanguage } from '@/mexerica/push-copy'
import { mayRing } from '@/mexerica/silence/ring'

import type { PushDeviceStore } from '@/lib/push/devices'
import type { FcmResponse } from '@/lib/push/fcm'
import type { IosSender } from '@/lib/push/ios'
import type { MayRing, NoticeKind } from '@/mexerica/silence/ring'

export type NoticeAlert = { title: string; body: string }

export type PhoneNotice = {
  /** What the Android app shows it as. */
  kind: string
  /** What it is about: decides whether it rings while the person silenced their notices. */
  about: NoticeKind
  teamId: string
  /** Notices with the same key replace each other, and repeat ones are held back. */
  key: string
  alert: (language: string | null) => NoticeAlert
  /** More fields the Android app reads, besides the title and body. */
  data?: Record<string, string>
  /** The conversation opening it on an iPhone shows. */
  sessionId?: string
  /** Asked only when there is a phone to send to; false keeps it from being sent. */
  claim?: () => Promise<boolean>
  clock?: (language: string | null) => string | undefined
}

export type NoticePushDeps = IosSender & {
  devices: PushDeviceStore
  /** The saved language the notice is worded in (MEP-402). */
  language?: (userId: string) => Promise<string>
  now: () => number
  fcmProject: () => string | null
  sendFcm: (projectId: string, message: unknown) => Promise<FcmResponse>
  mayRing?: MayRing
}

const defaults: NoticePushDeps = {
  credentials: apnsCredentials,
  send: sendApns,
  devices: pushDeviceStore,
  now: Date.now,
  fcmProject: fcmProjectId,
  sendFcm: sendMessage,
  language: accountLanguage,
  mayRing,
}

export function noticeFcmMessage(
  token: string,
  accountId: string,
  notice: PhoneNotice,
  alert: NoticeAlert,
  clock?: string,
) {
  return {
    message: {
      token,
      data: {
        accountId,
        kind: notice.kind,
        teamId: notice.teamId,
        collapseId: notice.key,
        title: alert.title,
        body: alert.body,
        ...notice.data,
        ...(clock ? { mexericaClock: clock } : {}),
      },
      android: { priority: 'NORMAL', ttl: '86400s', collapse_key: notice.key },
    },
  }
}

export function noticeApnsPayload(
  accountId: string,
  teamId: string,
  alert: NoticeAlert,
  clock?: string,
  sessionId?: string,
) {
  return {
    aps: { alert, sound: 'default', ...(clock ? { 'mutable-content': 1 } : {}) },
    accountId,
    teamId,
    ...(sessionId ? { sessionId } : {}),
    ...(clock ? { mexericaClock: clock } : {}),
  }
}

export function createNoticePush(deps: NoticePushDeps = defaults) {
  const { admit } = createPushAdmitter(deps.now)

  return async (userId: string, notice: PhoneNotice): Promise<void> => {
    const hasApns = Boolean(deps.credentials())
    const project = deps.fcmProject()

    if (!hasApns && !project) return
    const devices = await deps.devices.listForUser(userId)
    const ios = hasApns ? devices.filter((d) => d.platform === 'ios') : []
    const android = project
      ? devices.filter((d) => d.platform === 'android' && d.projectId === project)
      : []

    if (ios.length + android.length === 0) return
    if ((await deps.mayRing?.(userId, notice.about)) === false) {
      // Claimed all the same, so a notice told once is not told after the silence.
      await notice.claim?.()

      return
    }
    if (!admit(userId, notice.key)) return
    if (notice.claim && !(await notice.claim())) return
    const language = (await deps.language?.(userId)) ?? null
    const alert = notice.alert(language)
    const clock = notice.clock?.(language)
    const iosDelivery = sendIos(
      deps,
      ios,
      noticeApnsPayload(userId, notice.teamId, alert, clock, notice.sessionId),
      notice.key,
    )
    const androidDelivery = android.map(async (device) => {
      try {
        const result = await deps.sendFcm(
          project!,
          noticeFcmMessage(device.token, userId, notice, alert, clock),
        )

        if (result.deadToken) await deps.devices.removeToken(device.token)
        else if (result.status !== 200)
          logEvent('warn', 'push.fcm.rejected', { status: result.status })
      } catch {
        // Authentication/transport errors can contain credentials: never log raw provider errors.
        logEvent('warn', 'push.fcm.send_failed', { kind: notice.kind })
      }
    })

    await Promise.all([iosDelivery, ...androidDelivery])
  }
}
