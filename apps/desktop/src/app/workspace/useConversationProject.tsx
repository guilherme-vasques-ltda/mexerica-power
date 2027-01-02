// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

import { MenuItem } from '../../components/ui/menu'
import { useThisComputer } from '../../hooks/useThisComputer.ts'
import { t } from '../../i18n/index.ts'
import { agentTier } from '../../lib/agentName.ts'
import { useOpenedConversation } from '../../lib/openedConversation'
import { startNextTaskIn } from '../../lib/taskProjects.ts'
import { hasComputer } from '../../mexerica/computer/here.ts'
import { useConversationGuests } from '../../mexerica/guest-folders/useConversationGuests.tsx'
import { openMobileSimulator } from '../../mexerica/mobile-simulator/simulator-dock.ts'
import { useMobileSimulatorEnabled } from '../../mexerica/mobile-simulator/preference.ts'
import {
  openProjectCommands,
  openTurnChanges,
} from '../../mexerica/project-workspaces/commands-dock.ts'
import { ConversationSet } from '../../mexerica/project-workspaces/ConversationSet.tsx'
import { ConversationWorktree } from '../../mexerica/project-workspaces/ConversationWorktree.tsx'
import { useProjectWorkspaces } from '../../mexerica/project-workspaces/useProjectWorkspaces.ts'
import { workspaceRequest } from '../../mexerica/project-workspaces/projectWorkspaceClient.ts'
import { createWorkspaceTab } from '../workspaceTabFactory.ts'

import type {
  CommandContext,
  ProjectWorkspace,
} from '../../mexerica/project-workspaces/contract.ts'
import type { WorkspaceController } from './useWorkspaceController'

export function useConversationProject({
  ws,
  teamId,
  paneInFront,
}: {
  ws: WorkspaceController
  teamId: string
  paneInFront: boolean
}) {
  const {
    selectedSessionId,
    selectedSessionReadOnly,
    workspaceActions,
    setAgentSidebarPendingFork,
    chatPromptNonceRef,
    enqueueChatPrompt,
  } = ws
  const opened = useOpenedConversation(selectedSessionId ?? '')
  const computer = useThisComputer()
  const mobileSimulatorEnabled = useMobileSimulatorEnabled()
  const records = useProjectWorkspaces(teamId)
  const [managing, setManaging] = useState<string | null>(null)
  const [authorized, setAuthorized] = useState<ProjectWorkspace | null>(null)
  const worktree = selectedSessionReadOnly
    ? undefined
    : (records.find((item) => item.sessionId === selectedSessionId && selectedSessionId !== null) ??
      records.find((item) => item.workspacePath === opened?.workspace?.path))
  // The plan's own card says what happens to its copy.
  const managed = worktree?.forPlan ? undefined : worktree
  const projectPath = worktree?.sourceRoot ?? opened?.workspace?.path
  const localProject = Boolean(
    worktree ||
    (opened?.isOwner === true &&
      opened.runtimeId &&
      opened.workspace?.runtimeId === opened.runtimeId &&
      agentTier(
        {
          id: opened.runtimeId,
          label: opened.runtimeLabel ?? '',
        },
        computer,
      ) === 'local'),
  )
  const launchCommands = useCallback(
    (context: CommandContext) => {
      openProjectCommands(workspaceActions, teamId, context)
    },
    [workspaceActions, teamId],
  )

  useEffect(() => {
    if (!projectPath || !localProject || !window.api?.projectWorkspace) return
    let current = true

    void workspaceRequest('project-workspaces:project', teamId, { path: projectPath })
      .then((project) => {
        if (current) setAuthorized(project)
      })
      .catch(() => {})

    return () => {
      current = false
    }
  }, [teamId, projectPath, localProject])
  const projectId =
    worktree?.projectId ?? (authorized?.path === projectPath ? authorized?.id : undefined)
  const openWorkspaceId =
    worktree?.state === 'ready' && worktree.sessionId === selectedSessionId
      ? worktree.id
      : undefined

  useEffect(() => {
    if (!paneInFront || !projectId || !localProject || (worktree && !openWorkspaceId)) return
    void workspaceRequest('project-commands:activate', teamId, {
      projectId,
      workspaceId: openWorkspaceId,
    }).catch(() => {})
  }, [paneInFront, teamId, projectId, localProject, worktree, openWorkspaceId])

  const startIsolated = () => {
    if (!projectPath) return
    workspaceActions.selectSession(null, { teamId })
    startNextTaskIn(teamId, projectPath, undefined, undefined, undefined, {
      mode: 'worktree',
      branchSlug: 'task',
    })
    setManaging(null)
  }
  const openWorktreeTerminal = async () => {
    if (!worktree || !selectedSessionId) return
    const tab = createWorkspaceTab(teamId)

    if (
      await workspaceRequest('project-workspaces:terminal', teamId, {
        id: worktree.id,
        tabId: tab.id,
      })
    )
      workspaceActions.openTabInSession(
        selectedSessionId,
        { ...tab, active: 'team.terminal' },
        { openDock: true },
      )
  }
  const openWorktreeChanges = () => {
    if (worktree && selectedSessionId)
      openTurnChanges(workspaceActions, teamId, { worktreeId: worktree.id }, selectedSessionId)

    return Promise.resolve()
  }

  const askBotToFix = (prompt: string) => {
    chatPromptNonceRef.current += 1
    workspaceActions.setSessionReadOnly(false)
    enqueueChatPrompt({
      text: prompt,
      mode: 'text',
      autoSend: true,
      nonce: chatPromptNonceRef.current,
    })
  }

  const guests = useConversationGuests({
    teamId,
    sessionId: selectedSessionReadOnly ? null : selectedSessionId,
    records,
    onOpen: () => setManaging(null),
    onPrepare: (sessionId, text) => ws.openConversationWithDraft(sessionId, teamId, text),
  })
  const setId = worktree?.setId
  const badge = setId ? (
    <ConversationSet
      key={setId}
      setId={setId}
      members={records.filter((item) => item.setId === setId)}
      teamId={teamId}
      visible={paneInFront}
      managing={managing === setId}
      onManage={(open) => setManaging(open ? setId : null)}
      onAskBot={askBotToFix}
    />
  ) : (
    managed && (
      <ConversationWorktree
        key={managed.id}
        record={managed}
        teamId={teamId}
        visible={paneInFront}
        managing={managing === managed.id}
        onManage={(open) => setManaging(open ? managed.id : null)}
        onNew={startIsolated}
        onTerminal={openWorktreeTerminal}
        onChanges={openWorktreeChanges}
        onGuests={guests.open}
        suggestedMessage={opened?.title}
        onAskBot={askBotToFix}
      />
    )
  )
  const canIsolate =
    selectedSessionId &&
    !setId &&
    localProject &&
    !selectedSessionReadOnly &&
    Boolean(worktree || authorized?.baseBranch)
  const menu = (
    <>
      {canIsolate && (
        <MenuItem onClick={startIsolated}>{t('New conversation in isolated copy')}</MenuItem>
      )}
      {canIsolate && (
        <MenuItem
          onClick={() =>
            setAgentSidebarPendingFork({ sessionId: selectedSessionId, isolated: true })
          }
        >
          {t('Continue in an isolated copy')}
        </MenuItem>
      )}
      {managed && (
        <MenuItem onClick={() => setManaging(managed.setId ?? managed.id)}>
          {t('Manage isolated copy')}
        </MenuItem>
      )}
      {guests.open && <MenuItem onClick={guests.open}>{t('External guests')}</MenuItem>}
      {projectId && localProject && (!worktree || openWorkspaceId) && (
        <MenuItem onClick={() => launchCommands({ projectId, workspaceId: openWorkspaceId })}>
          {t('Project commands')}
        </MenuItem>
      )}
      {localProject &&
        hasComputer() &&
        mobileSimulatorEnabled &&
        typeof (window as { api?: { mobileSimulator?: unknown } }).api?.mobileSimulator ===
          'function' && (
          <MenuItem onClick={() => openMobileSimulator(workspaceActions, teamId)}>
            {t('Mobile simulator')}
          </MenuItem>
        )}
    </>
  )

  return {
    berga: opened?.berga,
    badge: guests.dialog ? (
      <>
        {badge}
        {guests.dialog}
      </>
    ) : (
      badge
    ),
    menu,
    managed: Boolean(worktree),
    openCommands: launchCommands,
  }
}
