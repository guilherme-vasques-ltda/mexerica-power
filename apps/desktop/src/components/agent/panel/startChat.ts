// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { isUploadOffline } from '../../../../shared/mexerica/upload-offline.ts'
import { canvasAtSend } from '../../../activeCanvas.ts'
import { t } from '../../../i18n/index.ts'
import { track } from '../../../lib/analytics.ts'
import {
  nextTaskGroupId,
  nextTaskProjectId,
  takeNextTaskWorkspace,
} from '../../../lib/taskProjects.ts'
import { confirmedModeApi } from '../../../mexerica/approval-default/confirm.ts'
import { computerWaitFields } from '../../../mexerica/computer-wait/sendFields.ts'
import { keepSend, keepsNow } from '../../../mexerica/files/keep-send.ts'
import { takesOfflineSends } from '../../../mexerica/queue/queue-first.ts'
import { toast } from '../../ui/toast.ts'

import { credentialSelectionSignature } from './credentialAccess.ts'
import { newConversationCredentialAccessForRequest } from './credentialRequest.ts'
import { optimisticSenderMetadata } from './optimisticSender.ts'
import { rememberDispatchedDraft } from './queuedAutoSend.ts'
import { markMessageSent } from './sentMessageMotion.ts'
import { retainOpenedTabs } from './sessionContinuity.ts'
import { newAgentStreamId, uid } from './stall.ts'
import { getAgentLocale } from './textUtils.ts'
import { toUiMessages } from './toUiMessages.ts'
import { turnStartFailed } from './turnStartFailed.ts'

import type { PreparedWorkspace } from '../../../mexerica/project-workspaces/prepare-turn.ts'
import type { PanelCtx } from './ctx'
import type { Message, Tab } from './model'
import type { TransferUploadPart } from './parts'

export type StartChatCtx = Pick<
  PanelCtx,
  | 'currentUser'
  | 'credentialAccessRef'
  | 'defaultPermissionMode'
  | 'kubeContextRef'
  | 'lastCredentialSyncedRef'
  | 'newConversationRuntime'
  | 'newConversationSessionConfig'
  | 'newConversationCredentialAccess'
  | 'setActiveId'
  | 'setBypassBySession'
  | 'setTabs'
  | 'syncTranscriptNow'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
  | 'onOpenAgentSettings'
>

// eslint-disable-next-line sonarjs/function-return-type
export function runStartChatWith(
  ctx: StartChatCtx,
  prompt: string,
  initialMessage?: Message,
  // First-message attachments: the chat opens at once with a loading card, and
  // the stream starts once `run` resolves the upload part.
  deferredUpload?: {
    messageId: string
    run: () => Promise<TransferUploadPart>
    filePaths?: string[]
  },
  prepared?: PreparedWorkspace & { planFirst?: { source: string } },
  // Kept for later (MEP-725), the draft is taken only once it is on disk.
): boolean | Promise<boolean> {
  const {
    currentUser,
    credentialAccessRef,
    defaultPermissionMode,
    kubeContextRef,
    lastCredentialSyncedRef,
    newConversationRuntime,
    newConversationSessionConfig,
    newConversationCredentialAccess,
    setActiveId,
    setBypassBySession,
    setTabs,
    syncTranscriptNow,
    tabsRef,
    teamId,
    uploadingTabsRef,
    urlRef,
    onOpenAgentSettings,
  } = ctx

  if (newConversationRuntime?.status !== 'active') {
    toast.error(
      t('Choose an available runtime'),
      t('Connect or enable a runtime in Settings → Computers.'),
      onOpenAgentSettings
        ? { action: { label: t('Runtime settings'), onClick: onOpenAgentSettings } }
        : undefined,
    )

    // Refused: no conversation was opened, so the draft stays with the caller.
    return false
  }
  const canvasContext = canvasAtSend(teamId)
  const id = uid()
  const sessionId = prepared?.sessionId ?? uid()
  const kept = {
    userId: currentUser?.id,
    teamId,
    sessionId,
    first: true,
    hasFiles: Boolean(deferredUpload),
  }
  const paired = Boolean(prepared?.alternative || prepared?.originalProject)
  const offline = keepsNow(kept)

  // Refuse before taking the project intent, which also holds the second draft.
  if (paired && offline) {
    toast.error(t('You are offline'))

    return false
  }
  const mexericaProjectId = prepared?.originalProject
    ? prepared.originalProject.projectId
    : nextTaskProjectId(teamId)
  const mexericaProjectGroupId = prepared?.originalProject
    ? prepared.originalProject.groupId
    : nextTaskGroupId(teamId)
  const selectedFolder = prepared?.originalProject
    ? undefined
    : takeNextTaskWorkspace(teamId, newConversationRuntime)
  const workspace = prepared
    ? { kind: 'folder' as const, path: prepared.workspacePath }
    : selectedFolder

  const title = prompt.length > 32 ? `${prompt.slice(0, 32)}…` : prompt
  const createdAt = Date.now()
  const userMsg: Message = initialMessage ?? {
    id: uid(),
    role: 'user',
    parts: [{ type: 'text', text: prompt }],
    createdAt,
    metadata: optimisticSenderMetadata(currentUser, createdAt),
  }
  const credentialAccess = newConversationCredentialAccess
  const credentialAccessForRequest = newConversationCredentialAccessForRequest(credentialAccess)
  const initialConfig = Object.keys(newConversationSessionConfig).length
    ? newConversationSessionConfig
    : undefined
  const creation = {
    locale: getAgentLocale(),
    credentialAccess: credentialAccessForRequest,
    // Only here: this call is what creates the conversation, and the
    // backend initializes it once on the first turn. Later turns must not
    // resend it, or changing the mode mid-conversation would be undone
    // by the next message.
    permissionMode: defaultPermissionMode,
    agentRuntime: newConversationRuntime.provider,
    runtimeId: newConversationRuntime.id,
    workspace,
    ...(prepared?.planFirst && { planFirst: prepared.planFirst }),
    mexericaProjectId,
    ...(mexericaProjectGroupId && { mexericaProjectGroupId }),
    ...(initialConfig ? { initialSessionConfig: initialConfig } : {}),
  }
  const keep = () =>
    keepSend(
      kept,
      { ...userMsg, parts: userMsg.parts.filter((part) => part.type !== 'transfer-upload') },
      deferredUpload?.filePaths ?? [],
      creation,
    )

  if (offline) {
    if (prepared?.planFirst) {
      toast.error(t('You are offline'), t('See the plan first when the connection is back.'))

      return false
    }

    return keep()
  }

  // Preserve the mode while transcript sync and the first turn initialize permissions.
  setBypassBySession((prev) => ({
    ...prev,
    [sessionId]: defaultPermissionMode === 'bypass',
  }))
  track('agent_chat_started', {
    prompt_length: prompt.length,
    has_initial_message: Boolean(initialMessage),
    // The chosen mode: bypass is a standing hand-over, so its share reads as trust per team.
    permission_mode: defaultPermissionMode,
  })

  if (!initialMessage) markMessageSent(userMsg.id)
  const streamId = newAgentStreamId()
  const streamStartedAt = Date.now()
  const initial: Tab = {
    id,
    sessionId,
    agentRuntime: newConversationRuntime.provider,
    runtimeId: newConversationRuntime.id,
    runtimeLabel: newConversationRuntime.label,
    title,
    messages: [userMsg],
    // While the attachment uploads the turn isn't streaming yet — the loading
    // card conveys progress and the stream starts once the upload resolves.
    streaming: !deferredUpload,
    connected: false,
    phase: null,
    streamId: deferredUpload ? null : streamId,
    streamStartedAt: deferredUpload ? null : streamStartedAt,
    error: null,
    credentialAccess,
    stored: false,
    ...(initialConfig ? { heldInitialSessionConfig: initialConfig } : {}),
    readOnly: false,
    slackThread: null,
  }

  credentialAccessRef.current.set(sessionId, initial.credentialAccess)
  lastCredentialSyncedRef.current.set(
    sessionId,
    credentialSelectionSignature(initial.credentialAccess),
  )
  setTabs((prev) => [...retainOpenedTabs(prev, uploadingTabsRef.current), initial])
  setActiveId(id)
  syncTranscriptNow(initial)

  const launch = (messages: Message[], sId: string) => {
    const draftText = userMsg.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n\n')

    rememberDispatchedDraft(sId, {
      id: userMsg.id,
      text: draftText,
      filePaths: deferredUpload?.filePaths ?? [],
      ...(userMsg.turnKind ? { turnKind: userMsg.turnKind } : {}),
    })
    void confirmedModeApi(
      window.api,
      () => setBypassBySession((prev) => ({ ...prev, [sessionId]: false })),
      { tabsRef, setTabs },
    )
      .agentStart({
        streamId: sId,
        sessionId,
        teamId,
        messages: toUiMessages(messages),
        ...creation,
        url: urlRef.current,
        kubeContext: kubeContextRef.current ?? undefined,
        canvasContext,
        ...(!paired &&
          !prepared?.planFirst && {
            ...(takesOfflineSends() ? { keepUnsent: 'first' as const } : {}),
            ...computerWaitFields(userMsg.id, { runtimeId: newConversationRuntime.id }, 'turn'),
          }),
      })
      .catch((err: unknown) => turnStartFailed(setTabs, sId, sessionId, err))
  }

  if (deferredUpload) {
    uploadingTabsRef.current.add(id)
    deferredUpload
      .run()
      .then((uploadPart) => {
        uploadingTabsRef.current.delete(id)
        const patched: Message = {
          ...userMsg,
          parts: userMsg.parts.map((p) => (p.type === 'transfer-upload' ? uploadPart : p)),
        }
        const next = { streaming: true, streamId: uid(), streamStartedAt: Date.now() }

        setTabs((prev) =>
          prev.map((t) =>
            t.id === id
              ? { ...t, messages: [patched], ...next, connected: false, phase: null, error: null }
              : t,
          ),
        )
        syncTranscriptNow({ ...initial, messages: [patched], ...next })
        launch([patched], next.streamId)
      })
      .catch(async (err: unknown) => {
        uploadingTabsRef.current.delete(id)
        // The connection dropped mid-file: this device keeps the message and goes on from there.
        if (isUploadOffline(err) && (await keep())) {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === id ? { ...t, messages: t.messages.filter((m) => m.id !== userMsg.id) } : t,
            ),
          )

          return
        }
        const patched: Message = {
          ...userMsg,
          parts: userMsg.parts.map((p) =>
            p.type === 'transfer-upload'
              ? {
                  ...p,
                  status: 'error' as const,
                  files: p.files.map((f) => ({ ...f, status: 'failed' })),
                }
              : p,
          ),
        }
        const halted = { streaming: false, streamId: null, streamStartedAt: null }

        setTabs((prev) =>
          prev.map((t) => (t.id === id ? { ...t, messages: [patched], ...halted } : t)),
        )
        // Persist the failed card so reopening the conversation doesn't show a
        // stale "uploading" state (the optimistic card was already synced).
        syncTranscriptNow({ ...initial, messages: [patched], ...halted })
        toast.apiError(t('Upload failed'), err)
      })

    return true
  }

  launch([userMsg], streamId)

  // The conversation opened and holds `userMsg`: the draft has been taken.
  return true
}
