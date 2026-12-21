// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { writeAccountStorage } from '../../app/accountStorage'
import { LAST_TEAM_STORAGE_KEY } from '../../app/workspaceTabState'
import { loadComposerDraft, newChatDraftKey } from '../../components/agent/panel/composerDrafts'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { startNextTaskIn } from '../../lib/taskProjects'
import { ATLAS_WEB_BASE_URL } from '../../lib/webBaseUrl'
import { listProjects, loadArea } from '../../mexerica/projects/client'
import { projectFolderForTask } from '../../mexerica/projects/task-folder'
import { askDraftChoice } from '../../mexerica/prompt-link/draftPromptStore'
import { promptLinkPayload } from '../../mexerica/prompt-link/preference'
import { useNotificationTargetOpener } from '../../mexerica/notification-target/useNotificationTargetOpener'
import { publicChatDraft } from '../../mexerica/public-chat-draft'
import { currentVoiceToTextAccount } from '../../mexerica/voice/voice-to-text'

import { exposeDockBrowserTabs } from './store/dockBrowserTabs'
import { selectScope } from './store/workspaceState'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { WorkspaceAccountsResult } from './useWorkspaceAccounts'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceInvitationsResult } from './useWorkspaceInvitations'
import type { WorkspaceNamespacesResult } from './useWorkspaceNamespaces'
import type { WorkspaceScopeActionsResult } from './useWorkspaceScopeActions'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTeamResourcesResult } from './useWorkspaceTeamResources'
import type { WorkspaceTeamsResult } from './useWorkspaceTeams'
import type { WorkspaceProps } from './workspaceProps'
import type { AgentChatDeepLinkPayload, AgentFocusSessionPayload } from '../../api'
import type { JournalChatTarget } from '../../lib/journalEvent'

type Args = WorkspaceProps &
  WorkspaceShellStateResult &
  WorkspaceActiveTabResult &
  WorkspaceTabSyncResult &
  WorkspaceTeamsResult &
  WorkspaceInvitationsResult &
  WorkspaceTeamResourcesResult &
  WorkspaceNamespacesResult &
  WorkspaceAccountsResult &
  WorkspaceScopeActionsResult

export function useWorkspaceAgentLinks(a: Args) {
  const pane = useWorkspacePane()
  const paneActive = pane?.active ?? true
  const focusSession = pane?.focusSession
  const {
    user,
    workspaceActions,
    setError,
    setAgentSidebarPendingImport,
    setAgentSidebarPendingFork,
    setAuditChatLocate,
    chatPromptNonceRef,
    workspaceStore,
    openConversationInNewTab,
    enqueueChatPrompt,
    openInChat,
    teams,
    teamsLoaded,
  } = a

  const openAgentChatDeepLink = useCallback(
    (payload: AgentChatDeepLinkPayload) => {
      if (payload.teamId) workspaceActions.enterTeam(payload.teamId)
      const teamId = payload.teamId ?? selectScope(workspaceStore.getState())?.teamId
      const effective = promptLinkPayload(payload)

      // As for any new task with a prompt: its composer is on the Tasks page.
      if (teamId) setSidebarMode(teamId, 1)
      const existing = teamId ? loadComposerDraft(newChatDraftKey(teamId, 'primary')) : null
      const hasDraft = Boolean(existing?.text.trim() || existing?.filePaths.length)
      const position = async () => {
        if (!effective.projectId || !teamId) return
        try {
          const project = (await listProjects(teamId)).find(
            (item) => item.id === effective.projectId,
          )

          if (!project) return
          if (effective.groupId) {
            const area = await loadArea(teamId, project.id)

            if (!area.groups.some((group) => group.id === effective.groupId)) return
          }
          const path = await projectFolderForTask(teamId, project)

          if (!path) return
          startNextTaskIn(teamId, path, project.name, project.id, effective.groupId)
        } catch {
          // Not found or no access: opens as any other link.
        }
      }
      const queue = (replace: boolean) => {
        chatPromptNonceRef.current += 1
        workspaceActions.setSessionReadOnly(false)
        if (effective.strippedInvisible)
          toast.info(t('We removed invisible characters from this link for safety'))
        // Left in the composer for the user to read and send.
        enqueueChatPrompt(publicChatDraft(effective, chatPromptNonceRef.current, { replace }))
      }
      const finish = () => {
        if (!hasDraft) {
          queue(false)

          return
        }
        void askDraftChoice().then((choice) => {
          if (choice !== 'cancel') queue(choice === 'replace')
        })
      }

      if (effective.projectId && teamId) void position().then(finish)
      else finish()
    },
    [chatPromptNonceRef, enqueueChatPrompt, workspaceActions, workspaceStore],
  )

  useEffect(() => {
    if (paneActive) return api.onAgentChatDeepLink(openAgentChatDeepLink)
  }, [paneActive, openAgentChatDeepLink])

  // Clicking the "agent finished" notification: the main process only raises
  // the window, so the surface still holding that conversation has to be
  // brought forward here.
  // The iPhone's Dock panel asks for one of its browser tabs the same way, naming the dock tab.
  const followTarget = useNotificationTargetOpener({
    teams,
    teamsLoaded,
    account: () => currentVoiceToTextAccount(user.id),
    workspaceStore,
    openConversation: (sessionId, teamId) => {
      if (!focusSession?.(sessionId, teamId)) openConversationInNewTab(sessionId, teamId)
    },
    setAuditChatLocate,
  })
  const focusAgentSession = useCallback(
    ({ sessionId, teamId, dockTab, target, clickSeq, owner }: AgentFocusSessionPayload) => {
      if (!followTarget({ sessionId, teamId, target, clickSeq, owner })) {
        if (!focusSession?.(sessionId, teamId)) openConversationInNewTab(sessionId, teamId)
      }
      if (!dockTab) return
      workspaceActions.activateTab(dockTab)
      workspaceActions.setDockOpen(true)
    },
    [focusSession, followTarget, openConversationInNewTab, workspaceActions],
  )

  useEffect(
    () =>
      exposeDockBrowserTabs({
        userId: user.id,
        getState: workspaceStore.getState,
        actions: workspaceStore.actions,
      }),
    [user.id, workspaceStore],
  )

  useEffect(() => {
    if (paneActive) return api.onAgentFocusSession(focusAgentSession)
  }, [paneActive, focusAgentSession])
  // The same click from a notification raised while the window was closed or reopening.
  useEffect(() => {
    if (paneActive) return api.onAgentFocusDeepLink(focusAgentSession)
  }, [paneActive, focusAgentSession])

  // "Open in chat" from the Plans library: stay on the current page, open the
  // docked agent sidebar, and seed the composer with a mention chip for the
  // plan (rendered as "Plan #N"), waiting for the user to send. Reuses the
  // same channel as the "Fix in chat" affordance.
  const planChatInFlightRef = useRef(false)
  const openPlanInChat = useCallback(
    (planId: string) => {
      const tid = selectScope(workspaceStore.getState())?.teamId

      // In-flight guard: rapid double-clicks must not enqueue overlapping
      // resume/fork operations.
      if (!planId || !tid || planChatInFlightRef.current) return
      planChatInFlightRef.current = true
      const seedPlanLink = () => openInChat(`${ATLAS_WEB_BASE_URL}/teams/${tid}/plans/${planId}`)

      // Continue a plan in the conversation it was proposed in:
      //  - your own plan  → resume that conversation in place (full context,
      //    writable; no duplicate fork);
      //  - someone else's → fork a writable copy carrying the context, since
      //    only the owner can write to the original.
      // Legacy plans with no source conversation fall back to seeding the
      // self-contained plan link.
      void api
        .agentGetPlan(planId, tid)
        .then((plan) => {
          if (!plan.sourceConversationId) {
            seedPlanLink()

            return
          }
          if (plan.createdBy === user.id) {
            workspaceActions.selectSession(plan.sourceConversationId)
          } else {
            // Clear the previously shown session first so sidebar reconciliation
            // can't race and clobber the forked tab.
            workspaceActions.selectSession(null)
            setAgentSidebarPendingFork(plan.sourceConversationId)
          }
        })
        .catch(seedPlanLink)
        .finally(() => {
          planChatInFlightRef.current = false
        })
    },
    [openInChat, setAgentSidebarPendingFork, user.id, workspaceActions, workspaceStore],
  )

  // Open a conversation surfaced by the Audit log: always a
  // read-only viewer, own session or not — an audit surface must never expose
  // approve/composer/fork. The backend already serves foreign team sessions
  // read-only; the flag additionally forces read-only for one's own.
  const openAuditConversation = useCallback(
    (sessionId: string, locate?: JournalChatTarget) => {
      if (!sessionId) return
      // A pending fork/import queued just before this click would land a
      // writable tab over the audit view — the audit open supersedes both.
      setAgentSidebarPendingFork(null)
      setAgentSidebarPendingImport(null)
      workspaceActions.selectSession(sessionId, { readOnly: true })
      setAuditChatLocate(locate ? { sessionId, target: locate } : null)
    },
    [
      setAgentSidebarPendingFork,
      setAgentSidebarPendingImport,
      setAuditChatLocate,
      workspaceActions,
    ],
  )

  const closeOtherPanes = useStableCallback(() => pane?.closeOtherPanes())
  const switchTeam = useCallback(
    (nextTeamId: string) => {
      closeOtherPanes()
      workspaceActions.switchTeam(nextTeamId)
      writeAccountStorage(LAST_TEAM_STORAGE_KEY, nextTeamId)
      setError(null)
    },
    [closeOtherPanes, setError, workspaceActions],
  )

  return {
    openPlanInChat,
    openAuditConversation,
    switchTeam,
  }
}

export type WorkspaceAgentLinksResult = ReturnType<typeof useWorkspaceAgentLinks>
