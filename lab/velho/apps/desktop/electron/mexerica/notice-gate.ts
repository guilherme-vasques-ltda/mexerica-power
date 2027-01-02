import { privateText } from '../../src/mexerica/redaction/privateText.ts'
// The one door every system notification of the main process goes through (MEP-1773), so none
// rings while the person silenced their notices. notice-gate.test.ts fails on any other.
import { Notification } from 'electron'

import { mayNotifyNow } from '../../../../packages/notice-rule/src/notice-rule.ts'

import type { NoticeKind, SilencedUntil } from '../../../../packages/notice-rule/src/notice-rule.ts'
import type { NotificationConstructorOptions } from 'electron'

let silencedUntil: SilencedUntil = null

/** What notice-silence.ts last read for the account in use. */
export function setSilencedUntil(value: SilencedUntil): void {
  silencedUntil = value
}

/** The notification to show, or null when this computer has none or the person silenced it. */
export function openNotice(
  kind: NoticeKind,
  options: NotificationConstructorOptions,
): Notification | null {
  if (!Notification.isSupported()) return null
  if (!mayNotifyNow({ kind, silencedUntil, now: new Date() })) return null

  return new Notification({
    ...options,
    title: options.title && privateText(options.title),
    subtitle: options.subtitle && privateText(options.subtitle),
    body: options.body && privateText(options.body),
  })
}
