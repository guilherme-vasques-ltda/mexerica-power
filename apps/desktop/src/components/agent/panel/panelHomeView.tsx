// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useEffect } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { t } from '../../../i18n'
import { agentTier } from '../../../lib/agentName'
import {
  pickNextTaskAgent,
  selectNextTaskWorkspace,
  useNextTaskIntent,
  useNextTaskLabel,
  useNextTaskProject,
  useTaskWorkspacePreparing,
} from '../../../lib/taskProjects'
import { onLocalRuntime } from '../../../mexerica/computer-wait/sendFields'
import { CloudWorkStatus } from '../../../mexerica/computers/CloudWorkStatus'
import { useCloudPlacement } from '../../../mexerica/computers/useCloudPlacement'
import { ContinueSessions } from '../../../mexerica/continue-sessions/ContinueSessions'
import { ProjectCommandsDock } from '../../../mexerica/project-workspaces/commands-dock.ts'
import { PlanFirstOption } from '../../../mexerica/plan-first/PlanFirstOption.tsx'
import { usePlanFirstPicked } from '../../../mexerica/plan-first/pick'
import { WorktreeSelector } from '../../../mexerica/project-workspaces/WorktreeSelector.tsx'
import { ProjectRulePreview } from '../../../mexerica/projects-area/home/RequestRules'
import { useQueueCapabilities } from '../../../mexerica/queue/state'
import { openAgentSetup } from '../../../views/onboarding/setup/agentSetupStore'

import { AgentHomePage } from './AgentHomePage'
import { newChatDraftKey } from './composerDrafts'
import { currentModel } from './creditNotice'
import { useLocalSessionImport } from './importLocalSession'
import { OfflineQueuedStrip } from './OfflineQueuedStrip'
import { noAgentToRun } from './runtimeControlSignOut'
import { useAddAgent } from './useAddAgent'
import { useOfflineOutbox } from './useOfflineOutbox'
import { useRuntimeModelConfig } from './useRuntimeModelConfig'

import type { RuntimeInstance } from '../../../types/runtime'
import type { ComposerSend } from './composerMentionChips'
import type { PanelViewCtx } from './ctx'

export function PanelHomePage({ c }: { c: PanelViewCtx }) {
  const {
    autoFocusComposer,
    defaultPermissionMode,
    homeDropRef,
    isTeamAdmin,
    newConversationRuntime,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    selectConversationRuntime,
    onPromptConsumed,
    pendingPromptReady,
    selectDefaultPermissionMode,
    sendInActive,
    stopActive,
    teamId,
    visibleHomeCredentialSelector,
  } = c
  const draftKey = newChatDraftKey(teamId, c.newChatDraftId)
  const project = useTaskProject(c)
  const projectLabel = useNextTaskLabel(c.teamId)
  const owner = useThisComputer()
  const intent = useNextTaskIntent(teamId)
  const preparing = useTaskWorkspacePreparing(teamId)
  const planFirst = usePlanFirstPicked()
  const copyPicked = intent?.workspace && intent.workspace.mode !== 'folder'
  const cloud = useCloudPlacement(
    c,
    draftKey,
    Boolean(preparing || copyPicked || (project && planFirst)),
  )
  const openCommands = useContext(ProjectCommandsDock)
  const local = Boolean(
    newConversationRuntime && agentTier(newConversationRuntime, owner) === 'local',
  )
  const workspaceControl = project &&
    teamId &&
    typeof window.api?.projectWorkspace === 'function' && (
      <WorktreeSelector
        key={teamId + project}
        teamId={teamId}
        folder={project}
        disabled={!local || preparing}
        preparing={preparing}
        active={c.homeShown}
        selection={intent?.workspace}
        onSelect={(selection) => selectNextTaskWorkspace(teamId, selection)}
        onCommands={(projectId) => openCommands?.({ projectId })}
      />
    )
  const addAgent = useAddAgent(teamId, selectConversationRuntime)
  const { importSession } = useLocalSessionImport({
    teamId,
    runtime: newConversationRuntime,
    openConversation: c.openConversation,
  })

  // The draft stays in the composer while setup runs over it.
  const onConnectAgent = noAgentToRun(
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
  )
    ? () => openAgentSetup(teamId)
    : undefined

  // A local agent still starting has no models to report yet.
  const modelRuntimeId =
    newConversationRuntime?.status === 'active' && !newConversationRuntime.starting
      ? newConversationRuntime.id
      : undefined
  const modelControl = useRuntimeModelConfig(
    teamId,
    modelRuntimeId,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
  )
  const queueCapabilities = useQueueCapabilities()
  const runtimeControl = {
    teamId,
    canUpdateTeamAgents: isTeamAdmin,
    value: newConversationRuntime,
    options: runtimeInstances,
    quotas: runtimeQuotas,
    // A new chat's banner warns about a Box's free model before the first message goes.
    model: modelRuntimeId ? currentModel(modelControl.data) : undefined,
    onSelect: (runtimeId: string) => {
      const agent = runtimeInstances.find((instance) => instance.id === runtimeId)

      pickNextTaskAgent(teamId, !agent || agentTier(agent, owner) === 'local')
      selectConversationRuntime(runtimeId)
    },
    loading: runtimeInstancesLoading,
    error: runtimeInstancesError,
    onSettings: onOpenAgentSettings,
    ...addAgent.control,
    onConnectAgent,
  }
  const newConversationModelControl = modelRuntimeId ? modelControl : undefined

  // A first message may wait for its offline computer, when the server holds sends (MEP-796).
  // A project task also needs this computer to open its workspace.
  const offline = useOfflineOutbox(c, useCurrentUser()?.id, 'home')
  // First messages this device keeps until it has a connection again (MEP-725).
  const queued = offline.items.length ? (
    <OfflineQueuedStrip
      items={offline.items}
      offline={offline.isOffline}
      busy={offline.busy}
      onTry={offline.retry}
      onDiscard={offline.discard}
    />
  ) : undefined
  const homeDelivery = {
    isOffline: offline.isOffline,
    keeps: offline.keeps,
    computerWait:
      queueCapabilities.computerWait &&
      newConversationRuntime?.status === 'active' &&
      onLocalRuntime(newConversationRuntime.id) &&
      !intent?.path,
  }
  const homeSend: ComposerSend = (text, filePaths, mentions, options) =>
    sendInActive(
      text,
      filePaths,
      undefined,
      undefined,
      mentions,
      options?.mode,
      options?.handoff,
      options?.completeWait,
      undefined,
      undefined,
      options?.modelHint,
    )
  const bypassControl = {
    active: defaultPermissionMode === 'bypass',
    onSelect: selectDefaultPermissionMode,
  }

  return (
    <>
      {addAgent.dialog}
      <AgentHomePage
        onImportSession={cloud.managed ? undefined : importSession}
        isTeamAdmin={isTeamAdmin}
        newChatRequest={c.newChatRequest}
        shown={c.homeShown}
        userName={c.userName}
        project={project ?? projectLabel ?? null}
        projectLabel={projectLabel}
        workspaceControl={cloud.managed ? undefined : workspaceControl}
        cloudStatus={
          teamId && c.homeShown ? (
            <>
              {cloud.picker}
              <CloudWorkStatus teamId={teamId} />
            </>
          ) : undefined
        }
        planControl={
          !cloud.managed && (
            <PlanFirstOption
              provider={newConversationRuntime?.provider}
              local={local}
              folder={project}
            />
          )
        }
        projectRules={
          teamId && intent?.projectId && c.homeShown ? (
            <ProjectRulePreview
              key={`${teamId}:${intent.projectId}`}
              teamId={teamId}
              projectId={intent.projectId}
            />
          ) : undefined
        }
        continueSessions={
          teamId && (
            <ContinueSessions
              teamId={teamId}
              shown={c.homeShown}
              onOpen={(id, title) => void c.openConversation(id, title)}
            />
          )
        }
        onSend={cloud.managed ? cloud.submit : homeSend}
        outbox={cloud.managed ? undefined : homeDelivery}
        queued={queued}
        onStop={stopActive}
        credentialSelector={visibleHomeCredentialSelector}
        runtimeControl={cloud.managed ? undefined : runtimeControl}
        newConversationModelControl={cloud.managed ? undefined : newConversationModelControl}
        bypassControl={cloud.managed ? undefined : bypassControl}
        // The page keeps both views mounted; only the one on screen takes a seed, or it is sent twice.
        pendingSeed={
          c.homeShown && pendingPromptReady
            ? { ...pendingPromptReady, autoSend: !cloud.managed && pendingPromptReady.autoSend }
            : null
        }
        onSeedConsumed={onPromptConsumed}
        autoFocusComposer={autoFocusComposer}
        dropRegisterRef={homeDropRef}
        teamId={teamId}
        draftKey={draftKey}
        conversationLabel={t('New conversation')}
        voiceVisible={c.visible && c.homeShown}
      />
    </>
  )
}

/** A task started from a project runs on this computer, where its folder is. */
function useTaskProject(c: PanelViewCtx): string | null {
  const { teamId, newConversationRuntime, runtimeInstances, selectConversationRuntime } = c
  const project = useNextTaskProject(teamId)
  const owner = useThisComputer()

  useEffect(() => {
    const here = (agent: RuntimeInstance) => agentTier(agent, owner) === 'local'

    if (!project || (newConversationRuntime && here(newConversationRuntime))) return
    const agent = runtimeInstances.find(
      (instance) => instance.status === 'active' && here(instance),
    )

    if (agent) selectConversationRuntime(agent.id)
  }, [project, newConversationRuntime, runtimeInstances, owner, selectConversationRuntime])

  return project
}
