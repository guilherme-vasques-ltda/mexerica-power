// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useState } from 'react'

import { runtimeAllows } from '../../../lib/runtimeExecution'
import { wrapCompactSend } from '../../../mexerica/compact/wrapSend'
import { currentContextUsage } from '../../../mexerica/chat/contextUsage'
import { useMachineNotices } from '../../../mexerica/machine-memory/useMachineNotices'
import { useModelRetirementNotice } from '../../../mexerica/model-retirement/useModelRetirementNotice'
import { composeMessageWithCitations } from '../../../mexerica/citations/citationModel'
import { clearCitations, useDraftCitations } from '../../../mexerica/citations/citationStore'
import { useDraftSources } from '../../../mexerica/chat/useDraftSources'
import { useHasNextPendingConversation } from '../../../mexerica/quick-send/nextPendingConversation'
import { useSteersOnSend } from '../../../mexerica/queue/state'
import { useQuotaSchedule } from '../../../mexerica/quota-schedule/use-quota-schedule'
import { useOfferStopAndSwitch } from '../../../mexerica/slow-start/exits'
import { warmOnTyping } from '../../../mexerica/chat/warmOnTyping'
import { useResponsesAttachmentsSend } from '../../../mexerica/responses-attachments/useResponsesAttachmentsSend'

import { currentModel } from './creditNotice'
import { runtimeSendRefusal } from './queuedAutoSend'
import { runtimeControlSendBlock, shouldSwitchAgent } from './runtimeControlSignOut'
import { useComposerActions } from './useComposerActions'
import { useComposerDraft } from './useComposerDraft'
import { useComposerMentions } from './useComposerMentions'
import { useComposerSlashCommands } from './useComposerSlashCommands'
import { useComposerState } from './useComposerState'
import { useSessionConfig } from './useSessionConfig'

import type { ComposerSend } from './composerMentionChips'
import type { ComposerProps } from './composerProps'

export type { ComposerProps } from './composerProps'

export function useComposer({
  variant = 'compact',
  newChat = false,
  onSend,
  onLocalCommand,
  onSendFirstQueued,
  outbox,
  quotaScheduleScope,
  canStop,
  runtimeState,
  queueWhileAwaitingApproval,
  readOnly = false,
  credentialSelector,
  runtimeControl,
  modelSession,
  videoDestination = 'blocked',
  modelLocked,
  newConversationModelControl,
  pendingSeed,
  onSeedConsumed,
  autoFocus = false,
  dropRegisterRef,
  draftKey,
  conversationLabel,
  mentionScope,
  imageScope,
  placeholder,
  promptSuggestion,
  promptSuggestionId,
  replies,
  onReplyReady,
  recall,
  agentMenu,
  aboveStatus,
}: ComposerProps) {
  const streaming = false
  const runtimeSendBlock = queueWhileAwaitingApproval ? null : runtimeSendRefusal(runtimeState)
  const runtimeCanCancel = canStop ?? runtimeAllows(runtimeState, 'cancel')
  const modelControl = useSessionConfig(
    modelSession,
    runtimeState ? !runtimeAllows(runtimeState, 'send') : streaming,
    true,
  )
  const hero = variant === 'hero'
  const agentSendBlock = runtimeControlSendBlock(runtimeControl)
  const steersOnSend = useSteersOnSend(runtimeState)
  const canSendNow = runtimeAllows(runtimeState, 'steer') && !runtimeAllows(runtimeState, 'reply')
  const hasNextPending = useHasNextPendingConversation()
  const ownAgentMenu = useState(false)
  const [agentMenuOpen, setAgentMenuOpen] = agentMenu ?? ownAgentMenu
  const switchAgent =
    newChat || (!runtimeControl?.statusOnly && shouldSwitchAgent(runtimeControl))
      ? () => setAgentMenuOpen(true)
      : undefined
  const state = useComposerState({
    hero,
    readOnly,
    streaming,
    autoFocus,
    focusKey: draftKey,
    promptSuggestion:
      pendingSeed || (aboveStatus && !replies) || outbox?.isOffline
        ? null
        : (replies?.options[0] ?? promptSuggestion),
    promptSuggestionId: replies?.id ?? promptSuggestionId,
    placeholder,
  })
  const { filePaths, isEmpty } = state
  const hasFiles = filePaths.length > 0 || state.pasteItems.length > 0
  const { machine, memoryHold, pressureHandoff } = useMachineNotices({
    runtimeControl,
    newChat,
    readOnly,
    hasUnsyncedLocalFiles: hasFiles,
    submit: () => actions.submit(),
    chooseOther: runtimeControl?.onSelect ? () => setAgentMenuOpen(true) : undefined,
  })
  const picker = modelSession ? modelControl : newConversationModelControl
  const retirement = useModelRetirementNotice(readOnly ? undefined : picker, Boolean(modelLocked))
  // Offline, what this window knows of the agent is old: the message waits here (MEP-725).
  const sendBlocked = outbox?.isOffline
    ? !(outbox.keeps === 'all' || (outbox.keeps === 'text' && !hasFiles))
    : Boolean(runtimeSendBlock ?? agentSendBlock ?? memoryHold.reason ?? retirement.reason) ||
      modelControl.saving

  const clearStoredDraft = useComposerDraft(state, readOnly ? undefined : draftKey)
  const sources = useDraftSources(state, readOnly, draftKey, mentionScope?.teamId, imageScope)
  const mentions = useComposerMentions(state.ref, state.syncEmpty, mentionScope, credentialSelector)
  const compact = { teamId: mentionScope?.teamId, sessionId: mentionScope?.sessionId, newChat }
  const slash = useComposerSlashCommands(
    state.ref,
    state.composingRef,
    state.syncEmpty,
    modelSession && !modelLocked && modelControl.data?.status !== 'unsupported'
      ? () => modelControl.setOpen(true)
      : undefined,
    {
      commands: runtimeState?.commands,
      runtimeId: runtimeControl?.value?.id ?? modelSession?.runtimeId,
      model:
        modelControl.saving || modelControl.queued?.length
          ? undefined
          : currentModel(modelControl.data),
      modelLimit: currentContextUsage(runtimeState, modelControl)?.limitTokens,
      teamId: modelSession?.teamId,
      sessionId: modelSession?.sessionId,
      mcpServerIds: credentialSelector?.value.mcpServerIds,
      compact,
      readOnly,
    },
  )
  const activeDraftKey = readOnly ? undefined : draftKey
  const citations = useDraftCitations(activeDraftKey)
  const quotaSchedule = useQuotaSchedule(quotaScheduleScope)
  const canScheduleText =
    quotaScheduleScope?.textOnly &&
    !outbox?.isOffline &&
    !modelControl.saving &&
    citations.length === 0 &&
    !hasFiles &&
    Boolean(quotaSchedule.offer)
  const attachments = useResponsesAttachmentsSend({
    ...modelSession,
    options: modelControl.data?.options,
    videoDestination,
  })
  const send: ComposerSend = (text, paths, people, options) =>
    onSend(text, paths, people, { ...options, imageThumbs: state.imageThumbs })
  const actions = useComposerActions(state, {
    draftKey: activeDraftKey,
    conversationLabel,
    sendBlocked,
    canSendNow,
    hasNextPending,
    readOnly,
    streaming,
    composeOutgoing:
      citations.length > 0 ? (text) => composeMessageWithCitations(citations, text) : undefined,
    onClearExtra: citations.length > 0 ? (key) => clearCitations(key ?? activeDraftKey) : undefined,
    clearStoredDraft,
    onWrite: () => warmOnTyping(modelSession, runtimeControl, machine.device?.memoryBlocked),
    onSend: wrapCompactSend(
      compact,
      mentions.wrapSend(slash.wrapSend(modelControl.wrapSend(attachments.wrapSend(send)))),
    ),
    onSchedule: canScheduleText ? quotaSchedule.submit : undefined,
    onSendFirstQueued,
    onLocalCommand,
    pendingSeed,
    onSeedConsumed,
    dropRegisterRef,
    recall,
  })

  useOfferStopAndSwitch({
    sessionId: modelSession?.sessionId,
    canSwitch: Boolean(
      recall && picker && !readOnly && !modelLocked && picker.data?.status !== 'unsupported',
    ),
    takeBack: actions.takeBack,
    openModels: () => picker?.setOpen(true),
  })
  const hasPayload = !isEmpty || hasFiles || citations.length > 0
  const sendDisabled = sendBlocked || !hasPayload || readOnly || actions.pastes.failed
  const available = !sendBlocked && citations.length === 0 && !actions.hasSecretDraft
  const canCompleteSuggestion = state.canCompleteSuggestion && (hero || available)
  const ready = available && state.readyForSuggestion && !pendingSeed && !outbox?.isOffline
  const readyKey = ready ? activeDraftKey : undefined

  useLayoutEffect(() => onReplyReady?.(readyKey), [onReplyReady, readyKey])

  return {
    streaming,
    runtimeSendBlock,
    runtimeCanCancel,
    modelControl,
    hero,
    agentSendBlock,
    steersOnSend,
    canSendNow,
    hasNextPending,
    agentMenuOpen,
    setAgentMenuOpen,
    switchAgent,
    state,
    filePaths,
    isEmpty,
    hasFiles,
    machine,
    memoryHold,
    pressureHandoff,
    picker,
    retirement,
    sources,
    mentions,
    compact,
    slash,
    activeDraftKey,
    citations,
    attachments,
    actions,
    quotaSchedule,
    canScheduleText,
    pastes: actions.pastes,
    hasPayload,
    sendDisabled,
    canCompleteSuggestion,
    readOnly,
  }
}
