// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, Notification } from 'electron'

import { noticeKindOf } from '../../shared/mexerica/notice-silence.ts'
import { parseNotificationTarget } from '../../shared/mexerica/notification-target.ts'
import { authSession } from '../auth-session.ts'
import { openAsAccount } from '../main/account-for-link.ts'
import { accountOf } from '../main/account-leave-core.ts'
import { openAppPath } from '../main/deep-links.ts'
import { openNotice } from '../mexerica/notice-gate.ts'
import { raiseWindow } from '../window-raise.ts'

import type { NotificationTarget } from '../../shared/mexerica/notification-target.ts'
import type { WebContents } from 'electron'

export function send(wc: WebContents, channel: string, payload: unknown) {
  if (wc.isDestroyed()) return
  wc.send(channel, payload)
}

export function broadcast(channel: string, payload: unknown) {
  for (const win of BrowserWindow.getAllWindows()) send(win.webContents, channel, payload)
}

// A shown Notification with no live JS reference can be garbage collected before
// the user gets to it, taking its click handler with it. macOS gives no
// guarantee that 'close' fires (an ignored notification just sits in Notification
// Center), so the bound is FIFO: the oldest are the least likely to still be
// clicked.
const liveNotifications = new Set<Notification>()
const MAX_LIVE_NOTIFICATIONS = 50

function retainNotification(n: Notification): () => void {
  liveNotifications.add(n)
  for (const oldest of liveNotifications) {
    if (liveNotifications.size <= MAX_LIVE_NOTIFICATIONS) break
    liveNotifications.delete(oldest)
  }

  return () => liveNotifications.delete(n)
}

let clickSeq = 0
const nextClickSeq = () => ++clickSeq

/** Brings the app forward and follows an account-scoped target through the renderer. */
export function focusAgentNotification(
  window: BrowserWindow,
  args: { owner: string; sessionId: string; teamId?: string; target?: NotificationTarget },
): void {
  if (accountOf(authSession.context()) !== args.owner || !raiseWindow(window)) return
  send(window.webContents, 'agent:focus-session', { ...args, clickSeq: nextClickSeq() })
}

// A renderer can reload without unmounting its conversation panes.
const visibleSessions = new WeakMap<WebContents, Set<string>>()

export function setVisibleSessions(sender: WebContents, sessionIds: string[]) {
  if (!visibleSessions.has(sender)) {
    sender.once('did-navigate', () => visibleSessions.delete(sender))
  }
  visibleSessions.set(sender, new Set(sessionIds))
}

// Every window's sidebar polls the same mentions, so each is announced once here.
// Only recent ones matter: an old mention is no longer new to any poll.
const announcedMentions = new Set<string>()
const MAX_ANNOUNCED_MENTIONS = 500
const BOT_POST_COALESCE_MS = 20_000
const BOT_POSTS_PER_MINUTE = 8
const announcedPosts = new Map<string, { at: number; seq: number }>()
let recentPosts: number[] = []

function rememberPost(key: string, seq: number, at: number) {
  announcedPosts.delete(key)
  announcedPosts.set(key, { at, seq })
  for (const oldest of announcedPosts.keys()) {
    if (announcedPosts.size <= MAX_ANNOUNCED_MENTIONS) break
    announcedPosts.delete(oldest)
  }
}

export function notifyBotPost(args: {
  activitySeq: number
  title: string
  body: string
  sessionId: string
  teamId: string
  owner: string
  parentWindow?: BrowserWindow | null
}): void {
  if (!args.owner || args.owner !== accountOf(authSession.context())) return
  const key = JSON.stringify([args.owner, args.teamId, args.sessionId])
  const previous = announcedPosts.get(key)
  const now = Date.now()

  if (args.activitySeq <= (previous?.seq ?? 0)) return
  if (previous && now - previous.at < BOT_POST_COALESCE_MS) {
    previous.seq = args.activitySeq

    return
  }
  recentPosts = recentPosts.filter((at) => now - at < 60_000)
  if (recentPosts.length >= BOT_POSTS_PER_MINUTE) return
  if (!notifyAgentStopped({ ...args, kind: 'other', target: undefined })) return
  recentPosts.push(now)
  rememberPost(key, args.activitySeq, now)
}

/** Someone @mentioned this person; clicking opens where they said it. */
export function notifyMention(args: {
  messageId: string
  byBot?: boolean
  title: string
  body: string
  sessionId: string
  teamId?: string
  owner?: unknown
  parentWindow?: BrowserWindow | null
}): void {
  if (announcedMentions.has(args.messageId)) return
  announcedMentions.add(args.messageId)
  for (const oldest of announcedMentions) {
    if (announcedMentions.size <= MAX_ANNOUNCED_MENTIONS) break
    announcedMentions.delete(oldest)
  }
  const key = JSON.stringify([args.owner, args.teamId, args.sessionId])
  const previous = announcedPosts.get(key)

  if (args.byBot && previous && Date.now() - previous.at < BOT_POST_COALESCE_MS) return
  const shown = notifyAgentStopped({
    ...args,
    kind: 'mention',
    target: { kind: 'mention', messageId: args.messageId },
  })

  if (shown && args.byBot) rememberPost(key, previous?.seq ?? 0, Date.now())
}

// Fired by the renderer, not from the stream: a stream ending is not the turn
// stopping (step-cap pauses and client-tool handoffs both close one and continue
// with a fresh streamId), and only the renderer's end handler knows which it is.
// Title and body are composed there too — see src/lib/agentStopNotification.ts.
export function notifyAgentStopped(args: {
  title: string
  body: string
  sessionId: string
  teamId?: string
  target?: unknown
  /** What it is about (notice-rule.ts): decides whether it rings while notices are silenced. */
  kind?: unknown
  /** The account the asking window is in; only believed when it is the one in use now. */
  owner?: unknown
  parentWindow?: BrowserWindow | null
}): boolean {
  const { title, body, sessionId, teamId, parentWindow } = args
  // Written by the renderer: a target this app could not have written is not the same as none,
  // so its click is refused instead of opening the conversation.
  const target = parseNotificationTarget(args.target)
  const badTarget = args.target !== undefined && !target
  const current = accountOf(authSession.context())
  // Raised for the account its window is in, which must be the one in use now: any other has
  // no provenance, and its click is not followed.
  const owner = current !== null && args.owner === current ? current : null

  const focused = BrowserWindow.getFocusedWindow()

  if (focused && visibleSessions.get(focused.webContents)?.has(sessionId)) return false
  const n = openNotice(noticeKindOf(args.kind), { title, body })

  if (!n) return false
  const release = retainNotification(n)

  n.on('close', release)
  n.on('click', () => {
    release()
    // A click is only followed in the account it was raised for, in the window that raised it:
    // after a switch, or with no window left, nothing opens and nothing is kept.
    if (!badTarget && owner && parentWindow)
      focusAgentNotification(parentWindow, { sessionId, teamId, target, owner })
  })
  n.show()

  return true
}

// Every window's sidebar watches the same computers and finds a grant within a minute of each
// other, so one is announced once here. Only for a while: lost and given back later is news again.
const announcedShares = new Map<string, number>()
const SHARE_DEDUPE_MS = 5 * 60_000
const MAX_ANNOUNCED_SHARES = 500
// The renderer writes these; a longer one is not a notice this app wrote.
const MAX_SHARE_KEY = 256
const MAX_SHARE_TITLE = 200
const MAX_SHARE_BODY = 400

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

/**
 * A teammate let this person use (or manage) one of their computers. When the window that found
 * it is focused, it says it in a toast instead; otherwise a notification opens Computers & runtimes.
 */
export function notifyComputerShared(args: {
  key: string
  title: string
  body: string
  teamId: string
  parentWindow?: BrowserWindow | null
}): 'notification' | 'in-app' | 'duplicate' | 'silenced' {
  const { key, teamId, parentWindow } = args
  const title = clip(args.title, MAX_SHARE_TITLE)
  const body = clip(args.body, MAX_SHARE_BODY)
  // Raised for the account in use now; clicked maybe after a switch.
  const owner = accountOf(authSession.context())
  const now = Date.now()

  if (key.length > MAX_SHARE_KEY) throw new RangeError('Notice key too long')
  for (const [seen, at] of announcedShares)
    if (now - at > SHARE_DEDUPE_MS) announcedShares.delete(seen)
  if (announcedShares.has(key)) return 'duplicate'
  announcedShares.set(key, now)
  for (const oldest of announcedShares.keys()) {
    if (announcedShares.size <= MAX_ANNOUNCED_SHARES) break
    announcedShares.delete(oldest)
  }
  if (!Notification.isSupported()) return 'in-app'
  // Only the asking window shows its toast: another focused window would never see it.
  if (parentWindow?.isFocused()) return 'in-app'
  const n = openNotice('computer', { title, body })

  if (!n) return 'silenced'
  const release = retainNotification(n)

  n.on('close', release)
  n.on('click', () => {
    release()
    // The link opens Computers in the notice's team, whichever one is on screen by now.
    const open = () => openAppPath(`/teams/${encodeURIComponent(teamId)}/agents`)

    // Since raised, the app moved to another account: back to this one first.
    if (owner && accountOf(authSession.context()) !== owner) void openAsAccount(owner, open)
    else void open()
  })
  n.show()

  return 'notification'
}
