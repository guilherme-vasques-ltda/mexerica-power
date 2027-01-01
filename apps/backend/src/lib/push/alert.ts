// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { SessionAps } from './live-activity-quiet'
import type { notificationIdentity } from './notification-identity'

export type Alert = {
  title: string
  body: string
  subtitle?: string
  sessionId?: string
  teamId?: string
  aps?: SessionAps
  speaker?: ReturnType<typeof notificationIdentity> // Not the conversation it opens: a Bot in a channel.
  invite?: boolean // Limited apart from the conversation's other alerts, and only for who can read it.
}
