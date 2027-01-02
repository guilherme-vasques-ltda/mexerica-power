// Original clean-room implementation for Mexerica (MEP-1572).
import {
  parseClickSeq,
  parseNotificationTarget,
} from '../../../shared/mexerica/notification-target.ts'
import { toast } from '../../components/ui/toast'
import { openInboxQuestion } from '../search/inboxSearch'

import { isLatestClick, startClick } from './clickToken'
import { setPendingInboxTarget } from './pendingStore'
import { revealInboxQuestion } from './revealInbox'
import {
  approvalGoneText,
  foreignTeamText,
  messageGoneInChannelText,
  messageGoneInChatText,
  questionGoneText,
} from './texts'
import { realTimers } from './timers'

import type { NotificationTarget } from '../../../shared/mexerica/notification-target.ts'
import type { JournalChatTarget } from '../../components/agent/JournalPanel'
import type { InboxResolution, InboxTarget } from './inboxResolve'
import type { NotificationLocate } from './locateStore'
import type { Timers } from './timers'

export type OpenTargetDeps = {
  teams: readonly { id: string }[]
  currentTeamId: () => string | undefined
  /** Brings the conversation (or channel) up, where it is already open or in a tab. */
  openConversation: (sessionId: string, teamId?: string) => void
  openInbox: (teamId: string) => void
  /** A fresh answer from the server: this account can still open that conversation. */
  confirmAccess: (sessionId: string, teamId: string) => Promise<boolean>
  /** This window is still in the click's account, and that account still has the team. */
  stillAllowed: (teamId: string) => boolean
  setLocate: (locate: NotificationLocate | null) => void
  openChannelAtPost: (
    channelId: string,
    postId: string,
    guard: { onMissing: () => void; stillGo: () => boolean },
  ) => void
  /** Whether the post is on screen after one more look, scrolling to it when it is. */
  jumpToPost: (postId: string) => boolean
  timers?: Timers
}

export type FocusPayload = {
  sessionId: string
  teamId?: string
  target?: unknown
  /** The order the main process counted this click in; a dock request has none. */
  clickSeq?: unknown
  /** The account the notification was raised for. */
  owner?: unknown
}

const CHANNEL_RECHECK_MS = 1500

type Verdict = 'go' | 'foreign' | 'stale'

/**
 * The one gate, read after the last wait or read and right before anything shows: the click is
 * still the newest, this window is still in its account, and the team on screen is its team. A
 * click that moved to another team is refused with a neutral note; any other change is a no-op.
 */
function verdictOf(click: number, teamId: string, deps: OpenTargetDeps): Verdict {
  if (!isLatestClick(click) || !deps.stillAllowed(teamId)) return 'stale'

  return deps.currentTeamId() === teamId ? 'go' : 'foreign'
}

/** The same gate for what runs later still (a card being drawn, a transcript loading): silent. */
const stillGoFor = (click: number, teamId: string, deps: OpenTargetDeps) => () =>
  verdictOf(click, teamId, deps) === 'go'

function throughGate(click: number, teamId: string, deps: OpenTargetDeps, effect: () => void) {
  const verdict = verdictOf(click, teamId, deps)

  if (verdict === 'go') effect()
  else if (verdict === 'foreign') toast.info(foreignTeamText())
}

function openInboxTarget(
  click: number,
  teamId: string,
  sessionId: string,
  target: InboxTarget,
  deps: OpenTargetDeps,
) {
  const gone = target.kind === 'approval' ? approvalGoneText() : questionGoneText()

  const show = (outcome: Exclude<InboxResolution, { kind: 'waiting' }>) =>
    throughGate(click, teamId, deps, () => {
      if (outcome.kind === 'inbox') {
        openInboxQuestion(teamId, outcome.row, () => deps.openInbox(teamId))
        revealInboxQuestion(outcome.row.request.id, stillGoFor(click, teamId, deps), deps.timers)
        if (outcome.expired) toast.info(gone)

        return
      }
      // The card is not in the Inbox: only said so. The conversation is not opened in its place.
      toast.info(gone)
    })

  setPendingInboxTarget({
    click,
    teamId,
    sessionId,
    target,
    done: (outcome, waited) => {
      if (!isLatestClick(click)) return
      if (!waited) {
        show(outcome)

        return
      }
      // Access may have changed while the Inbox was awaited: asked again, and the gate comes after.
      void deps.confirmAccess(sessionId, teamId).then((allowed) => {
        if (allowed) show(outcome)
        else throughGate(click, teamId, deps, () => toast.info(foreignTeamText()))
      })
    },
  })
}

function openChannelMention(
  click: number,
  sessionId: string,
  teamId: string,
  messageId: string,
  deps: OpenTargetDeps,
) {
  const timers = deps.timers ?? realTimers
  const stillGo = stillGoFor(click, teamId, deps)
  // The channel may still be drawing its posts: one more look before saying it is gone.
  const onMissing = () => {
    timers.setTimeout(() => {
      if (!stillGo() || deps.jumpToPost(messageId)) return
      toast.info(messageGoneInChannelText())
    }, CHANNEL_RECHECK_MS)
  }

  deps.openConversation(sessionId, teamId)
  deps.openChannelAtPost(sessionId, messageId, { onMissing, stillGo })
}

function followTarget(
  click: number,
  sessionId: string,
  teamId: string,
  target: NotificationTarget | null,
  deps: OpenTargetDeps,
) {
  if (!target) {
    deps.openConversation(sessionId, teamId)
  } else if (target.kind === 'mention') {
    openChannelMention(click, sessionId, teamId, target.messageId, deps)
  } else if (target.kind === 'approval' || target.kind === 'question') {
    openInboxTarget(click, teamId, sessionId, target, deps)
  } else {
    const toolCallId = target.kind === 'failure' ? target.toolCallId : undefined
    const locate: JournalChatTarget | null = toolCallId
      ? { toolCallId }
      : target.messageId
        ? { messageId: target.messageId }
        : null

    deps.openConversation(sessionId, teamId)
    if (locate)
      deps.setLocate({
        click,
        sessionId,
        target: locate,
        missingNotice: messageGoneInChatText(),
        stillGo: stillGoFor(click, teamId, deps),
      })
  }
}

/**
 * Whether a notification click was raised for the account this window is in. A click carries the
 * account it was raised for; one for another account, or naming none, is never followed here. A
 * request with no click order (the dock) is not a notification click and is not judged.
 */
export function isForThisAccount(payload: FocusPayload, account: string | null): boolean {
  if (parseClickSeq(payload.clickSeq) === undefined) return true

  return account !== null && payload.owner === account
}

/**
 * Follows a notification click: its conversation, and what it pointed at in it. The target is
 * untrusted: it only picks among what this session already has (its team's Inbox rows, the open
 * transcript, the channel's posts), and nothing is opened before the server confirms this
 * account still has the conversation. Every click with a click order is handled here, refused or
 * not: it never falls back to the old way of opening a conversation. Returns false only for a
 * request with no click order (the dock), which is not a notification click.
 */
export function openNotificationTarget(payload: FocusPayload, deps: OpenTargetDeps): boolean {
  const clickSeq = parseClickSeq(payload.clickSeq)

  if (clickSeq === undefined) return false
  const click = startClick(clickSeq)

  // A click that arrives after a newer one was already followed: nothing to do.
  if (click === null) return true
  // Any click, with a target or without, ends the one still waiting.
  setPendingInboxTarget(null)
  deps.setLocate(null)
  // A target that is there but is not one this app wrote is refused; no target is a plain open.
  const parsed = payload.target === undefined ? null : parseNotificationTarget(payload.target)

  if (payload.target !== undefined && !parsed) return true
  const target = parsed ?? null
  // The team it was raised in: a click that does not name one is not given the one on screen.
  const { sessionId, teamId } = payload

  if (!teamId || !deps.teams.some((team) => team.id === teamId)) {
    toast.info(foreignTeamText())

    return true
  }
  // The team on screen is the click's team: no team is entered for it.
  if (teamId !== deps.currentTeamId()) {
    toast.info(foreignTeamText())

    return true
  }
  void deps.confirmAccess(sessionId, teamId).then((allowed) => {
    throughGate(click, teamId, deps, () => {
      if (allowed) followTarget(click, sessionId, teamId, target, deps)
      else toast.info(foreignTeamText())
    })
  })

  return true
}
