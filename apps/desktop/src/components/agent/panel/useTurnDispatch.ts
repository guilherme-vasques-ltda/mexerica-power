// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback } from 'react'

import { offersPlanFirst } from '../../../../shared/mexerica/plan-first.ts'
import { videoPath } from '../../../../shared/mexerica/video-attachments.ts'
import { api } from '../../../api.ts'
import { useCurrentUser } from '../../../hooks/useCurrentUser.ts'
import { useStableCallback } from '../../../hooks/useStableCallback.ts'
import { t } from '../../../i18n/index.ts'
import { runtimeAllows } from '../../../lib/runtimeExecution.ts'
import { markTaskWorkspacePreparing, nextTaskIntent } from '../../../lib/taskProjects.ts'
import { shownRuntimeStateLabel } from '../../../mexerica/chat/runtime-labels.ts'
import { onLocalRuntime } from '../../../mexerica/computer-wait/sendFields.ts'
import { keepSend, keepsNow, keepsTurns } from '../../../mexerica/files/keep-send.ts'
import { planFirstPicked } from '../../../mexerica/plan-first/pick.ts'
import { startWithPlan } from '../../../mexerica/plan-first/start.ts'
import { prepareWorkspace } from '../../../mexerica/project-workspaces/prepare-turn.ts'
import {
  knownConversationWorktree,
  refreshWorktrees,
  workspaceRequest,
} from '../../../mexerica/project-workspaces/projectWorkspaceClient.ts'
import { toast } from '../../ui/toast.ts'

import { makeAttachmentTurn } from './attachments.ts'
import { awaitListedAgent } from './awaitListedAgent.ts'
import { runDispatchTurn } from './dispatchTurn.ts'
import { finishHeldConversation, openHeldConversation } from './heldConversation.ts'
import { HOME_TAB_ID } from './model.ts'
import { runtimeMayAcceptLater } from './queuedAutoSend.ts'
import { canQueuePastApproval, routeSend } from './sendRouting.ts'
import { uid } from './stall.ts'
import { runStartChatWith } from './startChat.ts'
import { fileNameFromPath, getAgentLocale } from './textUtils.ts'
import { useQueueActions } from './useQueueActions.ts'
import { useSteering } from './useSteering.ts'

import type {
  AgentMessageMention,
  AgentMessageModelHint,
  AgentMessageReply,
} from '../../../api/agent-types'
import type { CloudSetupHandoffPart } from '../../../mexerica/cloud-setup-handoff.ts'
import type { RuntimeInstance } from '../../../types/runtime.ts'
import type { ComposerSendMode } from './composerMentionChips'
import type { PanelCtx } from './ctx'
import type { Message } from './model'
import type { TransferUploadPart } from './parts'

type Acc = Pick<
  PanelCtx,
  | 'activeId'
  | 'credentialAccessRef'
  | 'defaultPermissionMode'
  | 'kubeContextRef'
  | 'lastCredentialSyncedRef'
  | 'newConversationRuntime'
  | 'newConversationSessionConfig'
  | 'newConversationCredentialAccess'
  | 'onOpenAgentSettings'
  | 'sendableCredentialAccess'
  | 'setActiveId'
  | 'setBypassBySession'
  | 'setTabs'
  | 'stoppedRunIdsRef'
  | 'syncTranscriptNow'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
>

const workspacePreparations = new WeakSet<object>()

export function useTurnDispatch(acc: Acc) {
  const currentUser = useCurrentUser()
  const {
    activeId,
    credentialAccessRef,
    defaultPermissionMode,
    kubeContextRef,
    lastCredentialSyncedRef,
    newConversationRuntime,
    newConversationSessionConfig,
    newConversationCredentialAccess,
    onOpenAgentSettings,
    sendableCredentialAccess,
    setActiveId,
    setBypassBySession,
    setTabs,
    stoppedRunIdsRef,
    syncTranscriptNow,
    tabsRef,
    teamId,
    uploadingTabsRef,
    urlRef,
  } = acc
  const selectionCurrent = useStableCallback(
    (team: string, runtime: string | undefined, user: typeof currentUser) =>
      team === teamId &&
      runtime === newConversationRuntime?.id &&
      user?.id === currentUser?.id &&
      activeId === HOME_TAB_ID,
  )
  const startChatWith = useCallback(
    (
      prompt: string,
      initialMessage?: Message,
      // When the first message carries attachments, hold the agent
      // until the upload finalizes: the chat opens immediately with a loading
      // card, then `run` resolves the upload part and the stream starts.
      deferredUpload?: {
        messageId: string
        run: () => Promise<TransferUploadPart>
        filePaths?: string[]
      },
      automaticRuntime?: RuntimeInstance,
      // A prepared worktree takes the draft only after IPC. Regular sends keep their synchronous result.
      // eslint-disable-next-line sonarjs/function-return-type
    ): boolean | Promise<boolean> => {
      const start = (
        runtime: typeof newConversationRuntime,
        prepared?: Parameters<typeof runStartChatWith>[4],
        alternative?: string,
      ) =>
        runStartChatWith(
          {
            currentUser,
            setBypassBySession,
            defaultPermissionMode: automaticRuntime ? 'auto' : defaultPermissionMode,
            newConversationRuntime: runtime,
            newConversationSessionConfig: automaticRuntime ? {} : newConversationSessionConfig,
            newConversationCredentialAccess,
            credentialAccessRef,
            lastCredentialSyncedRef,
            setTabs,
            setActiveId,
            syncTranscriptNow,
            tabsRef,
            teamId,
            urlRef,
            kubeContextRef,
            uploadingTabsRef,
            onOpenAgentSettings,
          },
          alternative ?? prompt,
          alternative ? undefined : initialMessage,
          alternative ? undefined : deferredUpload,
          prepared,
        )

      const intent = nextTaskIntent(teamId)
      const selection = intent?.workspace

      const checked = async (launch: () => boolean | Promise<boolean>) => {
        const assigned = selection?.packageSource

        if (!assigned) return launch()
        if (!teamId) return false
        try {
          const { verifyPackageRequirements } =
            await import('../../../mexerica/bot-packages/package-readiness.ts')

          await verifyPackageRequirements(teamId, assigned)
        } catch (error) {
          toast.apiError(t('Could not send the message'), error, {
            fallback: t('Check your connection and try again.'),
          })

          return false
        }

        return (
          nextTaskIntent(teamId) === intent &&
          selectionCurrent(teamId, newConversationRuntime?.id, currentUser) &&
          (await launch())
        )
      }

      // The caller has checked this exact computer. A separate local preparation uses manual send.
      if (automaticRuntime) {
        if ((selection && selection.mode !== 'folder') || (intent?.path && planFirstPicked()))
          return false

        return selection?.packageSource
          ? checked(() => start(automaticRuntime))
          : start(automaticRuntime)
      }

      if (
        selection?.mode === 'worktree' &&
        selection.alternative !== undefined &&
        (deferredUpload || !selection.alternative.trim() || planFirstPicked() || !prompt.trim())
      ) {
        toast.error(t('Enter two text requests without attachments or a plan.'))

        return false
      }
      if (planFirstPicked() && selection?.mode === 'worktree' && selection.prepare) {
        toast.error(
          t('Could not prepare worktree. Your draft is still here.'),
          t('See the plan first'),
        )

        return false
      }
      if (planFirstPicked() && offersPlanFirst(newConversationRuntime?.provider))
        return checked(() =>
          startWithPlan({
            teamId,
            folder: intent?.path,
            runtime: newConversationRuntime,
            current: (runtimeId) =>
              nextTaskIntent(teamId) === intent &&
              selectionCurrent(teamId ?? '', runtimeId, currentUser),
            start,
          }),
        )

      if (intent?.path && selection && selection.mode !== 'folder' && teamId) {
        const chosen = newConversationRuntime

        if (chosen?.status !== 'active' || workspacePreparations.has(intent)) return false
        const folder = intent.path

        workspacePreparations.add(intent)
        markTaskWorkspacePreparing(intent, true)

        return (async () => {
          try {
            const project = await workspaceRequest('project-workspaces:project', teamId, {
              path: folder,
            })

            if (
              !project ||
              nextTaskIntent(teamId) !== intent ||
              !selectionCurrent(teamId, chosen.id, currentUser)
            )
              return false
            const reservation = { sessionId: uid(), projectId: project.id, runtimeId: chosen.id }
            const result = await prepareWorkspace(
              teamId,
              project,
              selection,
              reservation,
              () =>
                nextTaskIntent(teamId) === intent &&
                !planFirstPicked() &&
                selectionCurrent(teamId, chosen.id, currentUser),
            )

            if (!result) return false
            void refreshWorktrees(teamId).catch(() => {})

            if (!result.alternative) return await start(chosen, result)
            const second = result.alternative
            let openedFirst = false
            let openedBoth = false

            try {
              openedFirst = await start(chosen, result)
              if (!openedFirst) return false
              openedBoth = await start(
                chosen,
                {
                  ...second,
                  originalProject: { projectId: intent.projectId, groupId: intent.groupId },
                },
                second.prompt,
              )
            } catch (error) {
              if (!openedFirst) throw error
            } finally {
              if (!openedBoth) {
                await result.releaseUnused?.(openedFirst)
                if (openedFirst) toast.error(t('The second request could not start.'))
              }
            }

            // The draft has already been sent once, even if B failed.
            return true
          } catch {
            toast.error(t('Could not prepare worktree. Your draft is still here.'))

            return false
          } finally {
            workspacePreparations.delete(intent)
            markTaskWorkspacePreparing(intent, false)
          }
        })()
      }

      if (!newConversationRuntime?.starting || !teamId)
        return selection?.packageSource
          ? checked(() => start(newConversationRuntime))
          : start(newConversationRuntime)

      // A just-started local runtime is not in the team catalog yet: the send
      // is held until it is, and goes out then. If it never lists, the existing
      // toast says so.
      const waitForAgent = () =>
        awaitListedAgent(newConversationRuntime.id, () =>
          api.atlasListRuntimeInstances(teamId),
        ).then(async (listed) => {
          if (listed) return selection?.packageSource ? checked(() => start(listed)) : start(listed)
          toast.error(
            t('The local runtime is still starting'),
            t('Try again in a moment, or check this computer’s runtime in Settings → Computers.'),
          )

          return false
        })

      if (selection?.packageSource) return checked(waitForAgent)
      void waitForAgent()

      // Held: the conversation this opens owns the draft once it can start.
      return true
    },
    [
      currentUser,
      setBypassBySession,
      defaultPermissionMode,
      newConversationRuntime,
      newConversationSessionConfig,
      newConversationCredentialAccess,
      credentialAccessRef,
      lastCredentialSyncedRef,
      setTabs,
      setActiveId,
      syncTranscriptNow,
      tabsRef,
      teamId,
      urlRef,
      kubeContextRef,
      uploadingTabsRef,
      onOpenAgentSettings,
      selectionCurrent,
    ],
  )

  // Core "start a new turn in this specific tab" path. Shared by sendInActive
  // (the user typed and submitted while idle) and the queue-flush effect (a
  // follow-up parked during the previous turn is now ready to send). Reads the
  // tab fresh from the ref so it is safe to call against any tab, not just the
  // active one.
  //
  // Attachments: the user's message renders immediately with a
  // loading card; bytes stream Electron-main -> S3 in the background and the
  // turn only starts once the upload finalizes (the agent then pulls the files).
  const dispatchTurn = useCallback(
    (
      tabId: string,
      text: string,
      filePaths: string[],
      turnKind?: Message['turnKind'],
      questionId?: string,
      mentions?: AgentMessageMention[],
      completeWait?: (accepted: boolean) => void,
      replyTo?: AgentMessageReply,
      onSendFailed?: () => void,
      modelHint?: AgentMessageModelHint,
      completeReview?: (accepted: boolean) => void,
    ) =>
      runDispatchTurn(
        {
          currentUser,
          decisionReplyTo: questionId,
          replyTo,
          completeWait,
          completeReview,
          onSendFailed,
          teamId,
          tabsRef,
          uploadingTabsRef,
          setTabs,
          stoppedRunIdsRef,
          syncTranscriptNow,
          sendableCredentialAccess,
          credentialAccessRef,
          urlRef,
          kubeContextRef,
        },
        tabId,
        text,
        filePaths,
        turnKind,
        mentions,
        modelHint,
      ),
    [
      currentUser,
      teamId,
      tabsRef,
      uploadingTabsRef,
      setTabs,
      stoppedRunIdsRef,
      syncTranscriptNow,
      sendableCredentialAccess,
      credentialAccessRef,
      urlRef,
      kubeContextRef,
    ],
  )

  // A steer that cannot land goes out as a message, to wait its turn on the server.
  const sendSteering = useSteering({
    tabsRef,
    setTabs,
    teamId,
    currentUser,
    fallback: dispatchTurn,
  })

  // Reports whether the send took the draft. Every refusal below happens before
  // a message or queued entry exists, so the composer keeps the draft.
  const stillOnTab = useStableCallback(
    (tabId: string, team: string, user: typeof currentUser) =>
      activeId === tabId && teamId === team && user?.id === currentUser?.id,
  )
  const sendInActive = useCallback(
    (
      text: string,
      filePaths: string[] = [],
      turnKind?: Message['turnKind'],
      questionId?: string,
      mentions?: AgentMessageMention[],
      mode?: ComposerSendMode,
      handoff?: CloudSetupHandoffPart,
      completeWait?: (accepted: boolean) => void,
      replyTo?: AgentMessageReply,
      onSendFailed?: () => void,
      modelHint?: AgentMessageModelHint,
      automaticRuntime?: RuntimeInstance,
      // A prepared worktree takes the draft only after IPC. Regular sends keep their synchronous result.
      // eslint-disable-next-line sonarjs/function-return-type
    ): boolean | Promise<boolean> => {
      const trimmed = text.trim()
      const video = filePaths.some(videoPath)

      if (video && (activeId === HOME_TAB_ID || mode === 'computerWait')) {
        toast.error(
          t('Video attachments are not available here.'),
          t('Remove the video to send your message.'),
        )

        return false
      }

      if (modelHint?.required && activeId === HOME_TAB_ID) return false
      if (automaticRuntime && (activeId !== HOME_TAB_ID || mode === 'computerWait')) return false
      if (!trimmed && filePaths.length === 0) return false
      if (filePaths.length > 0 && !teamId) {
        toast.error(t('No team selected'), t('Select a team before attaching files.'))

        return false
      }
      if (activeId === HOME_TAB_ID && mode === 'computerWait') {
        if (
          !completeWait ||
          !teamId ||
          !newConversationRuntime ||
          turnKind ||
          questionId ||
          nextTaskIntent(teamId)?.path
        )
          return false
        const heldContext = {
          credentialAccessRef,
          newConversationCredentialAccess,
          newConversationRuntime,
          newConversationSessionConfig,
          setTabs,
          tabsRef,
          teamId,
          uploadingTabsRef,
        }
        const heldTab = openHeldConversation(
          heldContext,
          trimmed || filePaths.map(fileNameFromPath).join(', '),
        )

        if (!heldTab) return false
        void dispatchTurn(
          heldTab,
          trimmed,
          filePaths,
          undefined,
          undefined,
          mentions,
          (accepted) => {
            completeWait(accepted)
            const activate =
              accepted && selectionCurrent(teamId, newConversationRuntime.id, currentUser)

            // A different tab may have been opened while the request was pending.
            if (!accepted || activate) finishHeldConversation(heldContext, heldTab, accepted)
            if (activate) setActiveId(heldTab)
            if (!accepted) toast.error(t('Could not send the message'))
          },
          undefined,
          undefined,
          modelHint,
        )

        return true
      }
      if (activeId === HOME_TAB_ID) {
        const title = trimmed || filePaths.map(fileNameFromPath).join(', ')
        // First message: attachments use the deferred upload. The backend
        // session doesn't exist until startChatWith runs agentStart, so that
        // upload is team-scoped (see startChatWith).
        const { messageId, optimisticPart, buildUserMsg, runUpload } = makeAttachmentTurn(
          text,
          filePaths,
          teamId!,
          { turnKind, currentUser, mentions, replyTo, handoff, modelHint },
        )

        return startChatWith(
          title,
          buildUserMsg(filePaths.length > 0 ? optimisticPart() : null),
          filePaths.length > 0 ? { messageId, run: runUpload, filePaths } : undefined,
          automaticRuntime,
        )
      }
      const tab = tabsRef.current.find((t) => t.id === activeId)

      if (!tab || tab.readOnly) return false
      if (
        modelHint?.required &&
        (tab.streaming || !tab.berga || mode === 'computerWait' || questionId || turnKind)
      ) {
        toast.error(t('Could not send the message'), t('Required reviewers are unavailable here.'))

        return false
      }
      if (
        mode === 'computerWait' &&
        (!completeWait || !onLocalRuntime(tab.runtimeId) || tab.unsaved || turnKind || questionId)
      )
        return false
      const kept = {
        userId: currentUser?.id,
        teamId,
        sessionId: tab.sessionId,
        first: false,
        hasFiles: filePaths.length > 0,
      }

      // Mexerica (MEP-725): no connection, so this device keeps the message and sends it later.
      if (
        !turnKind &&
        !questionId &&
        !handoff &&
        !video &&
        !modelHint?.required &&
        mode !== 'computerWait' &&
        mode !== 'steer' &&
        keepsTurns(tab) &&
        keepsNow(kept)
      ) {
        const { buildUserMsg } = makeAttachmentTurn(text, [], teamId!, {
          currentUser,
          mentions,
          replyTo,
          modelHint,
        })

        return keepSend(kept, buildUserMsg(null), filePaths, {
          locale: getAgentLocale(),
          agentRuntime: tab.agentRuntime,
          runtimeId: tab.runtimeId,
          credentialAccess: sendableCredentialAccess(
            credentialAccessRef.current.get(tab.sessionId) ?? tab.credentialAccess,
          ),
        })
      }
      // eslint-disable-next-line sonarjs/function-return-type -- Only required reviews await admission.
      const send = () => {
        // A send held for an offline computer (MEP-796) or carrying a quote waits its own turn so /chat persists it.
        const route = routeSend(
          tab.runtimeState,
          turnKind,
          questionId,
          replyTo || mode === 'computerWait' || video || modelHint?.required ? 'queue' : mode,
        )

        // A refused steer falls back to the same server queue as an explicit queued send.
        if (route.steer) {
          // A steer belongs to the session it steers. With none registered yet
          // sendSteering would drop it in silence, so refuse it instead.
          if (!tab.sessionId) {
            toast.error(
              t("The runtime isn't ready yet"),
              t('Your message was not sent. Send it again.'),
            )

            return false
          }
          void sendSteering(activeId, trimmed, filePaths)

          return true
        }
        if (
          mode !== 'computerWait' &&
          !runtimeAllows(tab.runtimeState, 'reply') &&
          !runtimeMayAcceptLater(tab.runtimeState) &&
          !(trimmed && !questionId && !turnKind && canQueuePastApproval(tab.approvalCards))
        ) {
          toast.error(shownRuntimeStateLabel(tab.runtimeState))

          return false
        }
        if (uploadingTabsRef.current.has(activeId)) {
          toast.error(t('Attachment upload is still in progress'))

          return false
        }
        const review = modelHint?.required ? Promise.withResolvers<boolean>() : undefined

        void dispatchTurn(
          activeId,
          trimmed,
          filePaths,
          turnKind,
          route.decisionReplyTo,
          mentions,
          completeWait,
          replyTo,
          onSendFailed,
          modelHint,
          review?.resolve,
        ).catch(() => {
          review?.resolve(false)
          onSendFailed?.()
        })

        return review?.promise ?? true
      }

      if (!teamId || !tab.sessionId || !knownConversationWorktree(teamId, tab.sessionId))
        return send()

      return workspaceRequest('project-workspaces:can-send', teamId, {
        sessionId: tab.sessionId,
        runtimeId: tab.runtimeId,
      }).then(
        (allowed) => allowed && stillOnTab(tab.id, teamId, currentUser) && send(),
        () => {
          toast.error(t('This worktree is unavailable. Open a new conversation in a worktree.'))

          return false
        },
      )
    },
    [
      activeId,
      startChatWith,
      dispatchTurn,
      sendSteering,
      teamId,
      currentUser,
      stillOnTab,
      selectionCurrent,
      newConversationSessionConfig,
      credentialAccessRef,
      newConversationCredentialAccess,
      newConversationRuntime,
      setActiveId,
      setTabs,
      tabsRef,
      uploadingTabsRef,
    ],
  )

  const { steerQueued, removeQueued, moveQueuedUp } = useQueueActions({
    tabsRef,
    setTabs,
    teamId,
    sendSteering,
  })

  return { startChatWith, dispatchTurn, sendInActive, steerQueued, removeQueued, moveQueuedUp }
}
