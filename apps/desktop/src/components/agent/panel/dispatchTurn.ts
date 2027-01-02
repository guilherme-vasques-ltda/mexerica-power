// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- Selected media uses the same dispatch and queue as other messages. */
import { canvasAtSend } from '../../../activeCanvas.ts'
import { t } from '../../../i18n/index.ts'
import { track } from '../../../lib/analytics.ts'
import {
  replyFailure,
  SendUnconfirmed,
  waitForConfirmedSend,
} from '../../../mexerica/confirmed-send/confirmedSend.ts'
import { computerWaitFields } from '../../../mexerica/computer-wait/sendFields.ts'
import { keepsTurns } from '../../../mexerica/files/keep-send.ts'
import { receiptTurn } from '../../../mexerica/responses-attachments/handoff.ts'
import { takesOfflineSends } from '../../../mexerica/queue/queue-first.ts'
import { answeringInbox } from '../../../views/inbox/useInbox.ts'
import { toast } from '../../ui/toast.ts'

import { makeAttachmentTurn } from './attachments.ts'
import { supersedePendingApprovals, finalizeIncompleteTools } from './clientTools.ts'
import { prepareAttachmentTurn } from './prepareAttachmentTurn.ts'
import {
  failQueued,
  rememberDispatchedDraft,
  rememberSideSend,
  showQueued,
} from './queuedAutoSend.ts'
import { INTERRUPTED_TOOL_MESSAGE, newAgentStreamId } from './stall.ts'
import { getAgentLocale } from './textUtils.ts'
import { toPersistedMessages, toUiMessages } from './toUiMessages.ts'
import { turnStartFailed } from './turnStartFailed.ts'

import type {
  AgentMessageMention,
  AgentMessageModelHint,
  AgentMessageReply,
} from '../../../api/agent-types'
import type { PanelCtx } from './ctx'
import type { Message } from './model'
import type { TransferUploadPart } from './parts'

// Each tab's latest fork history import, which a message sent meanwhile waits for.
const forkImports = new Map<string, Promise<void>>()

/** The tab's latest fork history import, if it has one. */
export const forkImport = (tabId: string) => forkImports.get(tabId)

/** `decisionReplyTo`: the question a card's answer names. `computerWait`: held for an offline computer (MEP-796). */
export type DispatchTurnCtx = {
  decisionReplyTo?: string
  replyTo?: AgentMessageReply
  completeWait?: (accepted: boolean) => void
  completeReview?: (accepted: boolean) => void
  onSendFailed?: () => void
  confirmedCrop?: { chat: string; part: TransferUploadPart; accepted: () => void }
} & Pick<
  PanelCtx,
  | 'currentUser'
  | 'credentialAccessRef'
  | 'kubeContextRef'
  | 'sendableCredentialAccess'
  | 'setTabs'
  | 'stoppedRunIdsRef'
  | 'syncTranscriptNow'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
>

export async function runDispatchTurn(
  ctx: DispatchTurnCtx,
  tabId: string,
  text: string,
  filePaths: string[],
  turnKind?: Message['turnKind'],
  mentions?: AgentMessageMention[],
  modelHint?: AgentMessageModelHint,
) {
  const crop = ctx.confirmedCrop
  const canvasContext = canvasAtSend(ctx.teamId)
  const trimmed = text.trim()
  const rejectDraft = () => {
    ctx.completeReview?.(false)
    ctx.onSendFailed?.()
  }

  // Every attachment, images included, goes via the transfer store; the runtime gets local files.
  if (filePaths.length > 0 && !ctx.teamId) {
    toast.error(t('No team selected'), t('Select a team before attaching files.'))
    rejectDraft()

    return
  }
  const tab = ctx.tabsRef.current.find((t) => t.id === tabId)
  const busyOrBlocked =
    !tab || tab.unsaved || tab.foreign || tab.slackThread || tab.streaming || filePaths.length > 0
  const badCrop =
    crop &&
    (!ctx.teamId ||
      busyOrBlocked ||
      tab?.sessionId !== crop.chat ||
      ctx.uploadingTabsRef.current.has(tabId))

  if (
    (!trimmed && filePaths.length === 0 && !crop) ||
    !tab ||
    tab.readOnly ||
    badCrop ||
    (modelHint?.required && (ctx.decisionReplyTo || ctx.completeWait || tab.streaming))
  ) {
    rejectDraft()

    return
  }
  ctx.stoppedRunIdsRef.current.delete(tab.sessionId)
  const { fields, receipt, sentPaths, blocked, videoMessageId } = receiptTurn(
    tab.sessionId,
    filePaths,
    tab.agentRuntime,
  )

  if (blocked) {
    toast.error(
      t('Video attachments are not available here.'),
      t('Remove the video to send your message.'),
    )
    ctx.completeWait?.(false)
    rejectDraft()

    return
  }
  const draft = makeAttachmentTurn(text, sentPaths, ctx.teamId!, {
    turnKind,
    currentUser: ctx.currentUser,
    mentions,
    replyTo: ctx.replyTo,
    modelHint,
    draftMessageId: videoMessageId,
  })
  const { messageId, buildUserMsg } = draft
  const baseMessages =
    tab.claudeCodeRuntimeAttached || tab.runtimeState?.schemaVersion === 2
      ? tab.messages
      : supersedePendingApprovals(finalizeIncompleteTools(tab.messages, INTERRUPTED_TOOL_MESSAGE))
  const keepable =
    keepsTurns(tab) &&
    takesOfflineSends() &&
    !crop &&
    !receipt &&
    !turnKind &&
    !modelHint?.required &&
    !ctx.decisionReplyTo &&
    !ctx.completeWait
  const prepared = sentPaths.length
    ? await prepareAttachmentTurn(ctx, tab, baseMessages, draft, sentPaths, trimmed, keepable)
    : null

  if (prepared === 'kept') return

  if (sentPaths.length && !prepared) {
    ctx.completeWait?.(false)
    rejectDraft()

    return
  }
  const attachmentScope = prepared?.attachmentScope

  track('agent_message_sent', {
    message_length: trimmed.length,
    file_count: crop ? 1 : filePaths.length,
    has_files: Boolean(crop) || filePaths.length > 0,
    turn_index: tab.messages.length,
  })
  const userMsg = buildUserMsg(crop?.part ?? prepared?.uploadPart ?? null)
  const streamId = newAgentStreamId()
  const streamStartedAt = Date.now()

  const wait = ctx.completeWait && { pendingComputerWait: true, completeWait: ctx.completeWait }
  const sendDraft = { id: messageId, text, filePaths: sentPaths, turnKind, ...wait }

  if (!crop && !receipt) rememberDispatchedDraft(streamId, sendDraft)
  // Patch the optimistic message (already rendered for uploads), or append it.
  const current = ctx.tabsRef.current.find((t) => t.id === tabId) ?? tab
  const nextMessages = current.messages.some((m) => m.id === messageId)
    ? current.messages.map((m) => (m.id === messageId ? userMsg : m))
    : [...baseMessages, userMsg]
  const held = Boolean(ctx.completeWait)
  const sideSend = held || Boolean(current.streaming && current.streamId)
  const discardPendingReview = () =>
    ctx.setTabs((previous) =>
      previous.map((entry) =>
        entry.id === tabId
          ? { ...entry, messages: entry.messages.filter((message) => message.id !== messageId) }
          : entry,
      ),
    )

  if (modelHint?.required && sideSend) {
    discardPendingReview()
    rejectDraft()

    return
  }
  const credentialAccess = ctx.sendableCredentialAccess(
    ctx.credentialAccessRef.current.get(tab.sessionId) ?? tab.credentialAccess,
  )

  // The Inbox badge drops the question this answers at once; a failed send shows it again.
  const startTurn = (messages: Message[]) =>
    answeringInbox(
      ctx.decisionReplyTo,
      window.api.agentStart({
        decisionReplyTo: ctx.decisionReplyTo,
        ...(modelHint?.required ? { requiredReview: true as const } : {}),
        streamId,
        sessionId: tab.sessionId,
        agentRuntime: tab.agentRuntime,
        runtimeId: tab.runtimeId,
        initialSessionConfig:
          (!sideSend || held) && !tab.stored ? tab.heldInitialSessionConfig : undefined,
        teamId: ctx.teamId,
        messages: toUiMessages(messages),
        baseIndex: tab.historyBaseIndex,
        locale: getAgentLocale(),
        url: ctx.urlRef.current,
        kubeContext: ctx.kubeContextRef.current ?? undefined,
        canvasContext,
        credentialAccess,
        ...fields,
        ...(attachmentScope ? { attachmentScope } : {}),
        ...(keepable ? { keepUnsent: 'turn' as const } : {}),
        ...computerWaitFields(messageId, tab, held ? 'held' : sideSend ? 'side' : 'turn'),
      }),
    )

  // Import a fork's copied history first: syncing this message first stops /chat attributing it.
  const forkHistory = tab.unsaved && baseMessages.some((m) => m.role === 'user')

  // The tab shows a running turn: send at once without taking its stream. The
  // server queues the message behind that turn, or starts it if it just ended.
  // A fork's first turn may still be importing: start after that turn, never import.
  if (sideSend) {
    rememberSideSend(streamId, tabId)
    ctx.setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? showQueued({ ...t, messages: t.messages.filter((m) => m.id !== messageId) }, sendDraft)
          : t,
      ),
    )
    void (forkImports.get(tabId) ?? Promise.resolve())
      .then(() =>
        startTurn(
          ctx.completeWait
            ? [userMsg]
            : [...current.messages.filter((m) => m.id !== messageId), userMsg],
        ),
      )
      .catch((err: unknown) => {
        ctx.completeWait?.(false)
        ctx.onSendFailed?.()
        ctx.setTabs((prev) => prev.map((t) => (t.id === tabId ? failQueued(t, messageId, err) : t)))
      })

    return
  }

  const running = {
    messages: nextMessages,
    streaming: true,
    connected: false,
    phase: null,
    streamId,
    streamStartedAt,
    error: null,
    agentSetupRequired: null,
    credentialAccess,
  }

  ctx.setTabs((prev) =>
    prev.map((t) => {
      if (t.id !== tabId) return t
      // A fork stays unsaved until its history import lands.
      const unsaved = forkHistory && t.unsaved

      return { ...t, ...running, bootQuiet: false, promptSuggestion: null, unsaved }
    }),
  )
  if (!forkHistory && !modelHint?.required) ctx.syncTranscriptNow({ ...tab, ...running })
  const importForkHistory = forkHistory
    ? window.api.agentSyncConversationTranscript({
        sessionId: tab.sessionId,
        agentRuntime: tab.agentRuntime,
        runtimeId: tab.runtimeId,
        teamId: ctx.teamId,
        title: tab.title,
        messages: toPersistedMessages(baseMessages),
        import: true,
      })
    : Promise.resolve()

  if (forkHistory) forkImports.set(tabId, importForkHistory)
  const dispatched = importForkHistory
    .then(() => {
      if (forkHistory) {
        ctx.setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, unsaved: false } : t)))
      }

      return modelHint?.required
        ? waitForConfirmedSend(
            streamId,
            () => startTurn(nextMessages),
            (type) => type === 'atlas-review-accepted',
          )
        : startTurn(nextMessages)
    })
    .then(() => {
      ctx.completeReview?.(true)
      crop?.accepted()
    })
    .catch((err: unknown) => {
      rejectDraft()
      if (modelHint?.required) {
        if (!(err instanceof SendUnconfirmed)) discardPendingReview()
        toast.error(t('Could not send the message'), replyFailure(err))
      }
      // The Inbox shows no transcript: the question it put back needs a reason.
      if (ctx.decisionReplyTo) toast.apiError(t('Could not send your answer'), err)
      turnStartFailed(ctx.setTabs, streamId, tab.sessionId, err)
    })

  if (crop) await dispatched
}
