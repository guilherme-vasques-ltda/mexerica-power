// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the machine RAM meter adds its lines */
import clsx from 'clsx'
import { useState } from 'react'

import { t } from '../../../i18n'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { withEngine } from '../../../mexerica/chat/chatEngine'
import { ComposerCard } from '../../../mexerica/chat/ComposerCard'
import { ComposerContext } from '../../../mexerica/chat/ChatContextStatus'
import { RenewalQuestion } from '../../../mexerica/compact/RenewalQuestion'
import { wrapCompactSend } from '../../../mexerica/compact/wrapSend'
import { currentContextUsage } from '../../../mexerica/chat/contextUsage'
import { NativeToolsProof } from '../../../mexerica/chat/NativeToolsProof'
import { NextPromptBar } from '../../../mexerica/next-prompt/NextPromptBar'
import { MachineRamStatus } from '../../../mexerica/machine-memory/MachineRamStatus'
import { useMachineNotices } from '../../../mexerica/machine-memory/useMachineNotices'
import { useModelRetirementNotice } from '../../../mexerica/model-retirement/useModelRetirementNotice'
import { CopyPromptLinkButton } from '../../../mexerica/prompt-link/CopyPromptLinkButton'
import { CitationChipsList } from '../../../mexerica/citations/CitationChip'
import { composeMessageWithCitations } from '../../../mexerica/citations/citationModel'
import { clearCitations, useDraftCitations } from '../../../mexerica/citations/citationStore'
import { useDraftSources } from '../../../mexerica/chat/useDraftSources'
import { useHasNextPendingConversation } from '../../../mexerica/quick-send/nextPendingConversation'
import { QuickSendKeycaps } from '../../../mexerica/quick-send/QuickSendKeycaps'
import { useSteersOnSend } from '../../../mexerica/queue/state'
import { useOfferStopAndSwitch } from '../../../mexerica/slow-start/exits'
import { useResponsesAttachmentsSend } from '../../../mexerica/responses-attachments/useResponsesAttachmentsSend'
import { modelSupportsNativeAudio } from '../../../mexerica/voice/nativeAudio'

import { AttachmentChips } from './composerAttachments'
import { ComposerEditor, ComposerSendControls, ComposerSecondaryControls } from './composerControls'
import { editorEvents } from './composerEditorEvents'
import { ComposerAttachmentMenu } from './composerMenus'
import { ComposerOverlays } from './ComposerOverlays'
import { ComposerPlan } from './ComposerPlan'
import { currentModel } from './creditNotice'
import { ModelSelector } from './ModelSelector'
import { OfflineComposeActions } from './offlineCompose'
import { runtimeSendRefusal } from './queuedAutoSend'
import { ReadOnlyConversationNotice } from './ReadOnlyNotice'
import { runtimeControlSendBlock, shouldSwitchAgent } from './runtimeControlSignOut'
import { useComposerActions } from './useComposerActions'
import { useComposerDraft } from './useComposerDraft'
import { useComposerMentions } from './useComposerMentions'
import { useComposerSlashCommands } from './useComposerSlashCommands'
import { useComposerState } from './useComposerState'
import { useSessionConfig } from './useSessionConfig'

import type { ChatImageScope } from '../../../../shared/mexerica/chat-images'
import type { AgentConversation, AgentSlackThread, LocalAgentSessionInfo } from '../../../api'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'
import type { ComposerSend } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { ModelControl } from './ModelSelector'
import type { RuntimeControl } from './RuntimeSelector'
import type { OfflineComposer } from './offlineCompose'
import type { ModelSession } from './useSessionConfig'
import type { ViewOnlyNotice } from './viewOnlyNotice'
import type { ReactNode } from 'react'

export function Composer({
  variant = 'compact',
  newChat = false,
  onSend,
  onSendFirstQueued,
  outbox,
  onStop,
  canStop,
  runtimeState,
  queueWhileAwaitingApproval,
  executing = false,
  readOnly = false,
  readOnlyNotice,
  activitySource,
  slackThread,
  credentialSelector,
  runtimeControl,
  modelSession,
  videoDestination = 'blocked',
  modelLocked,
  newConversationModelControl,
  bypassControl,
  pendingSeed,
  onSeedConsumed,
  autoFocus = false,
  sidebar = false,
  dropRegisterRef,
  draftKey,
  conversationLabel,
  voiceVisible,
  onOpenConversation,
  onImportSession,
  mentionScope,
  imageScope,
  placeholder,
  promptSuggestion,
  promptSuggestionId,
  nextPrompt,
  replies,
  recall,
  agentMenu,
  workspaceControl,
  queued,
  aboveStatus,
}: {
  variant?: 'compact' | 'hero'
  newChat?: boolean // a new chat fixes an unusable agent by picking another
  onSend: ComposerSend
  /** Sends the first eligible queued message when Cmd/Ctrl+Enter is pressed on an empty composer. */
  onSendFirstQueued?: () => void
  outbox?: OfflineComposer
  onStop: () => void
  /** Something is ahead of this person (canStopTurn); without it, what the runtime can cancel. */
  canStop?: boolean
  runtimeState?: RuntimeExecution
  queueWhileAwaitingApproval?: boolean
  executing?: boolean
  readOnly?: boolean
  /** While `readOnly`: the viewer's way on, beside the read-only copy. */
  readOnlyNotice?: ViewOnlyNotice
  activitySource?: AgentConversation['activitySource']
  slackThread?: AgentSlackThread | null
  credentialSelector?: CredentialSelectorControl
  runtimeControl?: RuntimeControl
  modelSession?: ModelSession
  videoDestination?: 'turn' | 'topic' | 'blocked' | { channelId: string }
  /** Mexerica: why the conversation's model cannot be changed here; shown in place of the picker's choices. */
  modelLocked?: string
  /** Model settings for a conversation that does not exist yet. */
  newConversationModelControl?: ModelControl
  /** Auto Mode ↔ Bypass Permissions picker; absent while the conversation has no session. */
  bypassControl?: { active: boolean | undefined; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocus?: boolean
  /** Docked sidebar variant: matches the left content card's larger radius. */
  sidebar?: boolean
  // Panel-level drag-and-drop: the whole chat panel is the drop zone, and the composer publishes
  // its attach handler here so the panel routes a drop to whichever composer is visible.
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Where this composer's unsent text is kept; see composerDraftKey. */
  draftKey?: string
  conversationLabel?: string
  voiceVisible?: boolean
  onOpenConversation?: () => void
  /** Continue a local Claude Code / Codex session on the selected agent. Only
   *  the new-conversation composer has one; elsewhere the session list keeps
   *  attaching the log as a file. */
  onImportSession?: (session: LocalAgentSessionInfo, withChildren?: boolean) => void
  /** Turns on @teammate mentions; with a session, mentioned outsiders get an
   *  invite prompt after sending. */
  mentionScope?: Parameters<typeof useComposerMentions>[2]
  /** Mexerica: the person's own saved conversation, for Create or edit images. */
  imageScope?: ChatImageScope
  placeholder?: string
  promptSuggestion?: string | null
  promptSuggestionId?: string
  nextPrompt?: import('../../../../shared/mexerica/next-prompt').NextPromptCapability
  /** Mexerica: suggested replies to the Bot's newest message (MEP-1770). */
  replies?: import('../../../mexerica/next-prompt/replies').ReplyOffer
  recall?: ComposerRecall
  agentMenu?: [boolean, (open: boolean) => void] // the panel's, for a failed turn's Switch runtime
  workspaceControl?: ReactNode
  queued?: ReactNode // what waits to send: under the banners above the composer, not behind them
} & Pick<Parameters<typeof ComposerOverlays>[0], 'aboveStatus'>) {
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
    onSend: wrapCompactSend(
      compact,
      mentions.wrapSend(slash.wrapSend(modelControl.wrapSend(attachments.wrapSend(send)))),
    ),
    onSendFirstQueued,
    pendingSeed,
    onSeedConsumed,
    dropRegisterRef,
    recall,
  })
  const { pastes } = actions

  useOfferStopAndSwitch({
    sessionId: modelSession?.sessionId,
    canSwitch: Boolean(
      recall && picker && !readOnly && !modelLocked && picker.data?.status !== 'unsupported',
    ),
    takeBack: actions.takeBack,
    openModels: () => picker?.setOpen(true),
  })
  const hasPayload = !isEmpty || hasFiles || citations.length > 0
  const sendDisabled = sendBlocked || !hasPayload || readOnly || pastes.failed
  const canCompleteSuggestion =
    state.canCompleteSuggestion &&
    (hero || (!sendBlocked && citations.length === 0 && !actions.hasSecretDraft))

  return (
    <div className={clsx(hero && 'pt-5', !hero && (sidebar ? 'pb-2' : 'pb-3'))}>
      <RenewalQuestion sessionId={compact.sessionId} />
      <div className="relative w-full">
        {queued}
        {attachments.ui}
        {memoryHold.notice}
        {retirement.notice}
        {pressureHandoff.banner}
        {!readOnly && (
          <OfflineComposeActions
            {...{ outbox, actions, filePaths, control: runtimeControl }}
            isEmpty={isEmpty && citations.length === 0}
            hasPendingPaste={pastes.items.length > 0}
            waitBlocked={
              modelControl.saving ||
              Boolean(runtimeSendBlock ?? retirement.reason) ||
              streaming ||
              pastes.failed ||
              pastes.waiting
            }
          />
        )}
        <ComposerOverlays
          {...{ aboveStatus, readOnly, runtimeControl, hero, switchAgent, modelControl }}
          inFlow={Boolean(queued)}
        />
        <div
          className={clsx(
            'relative surface-raised composer-surface bg-composer',
            hero ? 'rounded-[18px] px-3 pb-2.5 pt-3.5' : 'px-2.5 pb-2 pt-3',
            !hero && (sidebar ? 'rounded-lg [corner-shape:round]' : 'rounded-[14px]'),
          )}
        >
          {workspaceControl}
          {mentions.ui}
          {slash.ui}
          {sources.dialog}
          {!readOnly && <CitationChipsList draftKey={activeDraftKey} citations={citations} />}
          {actions.secretChips}
          {hasFiles && (
            <AttachmentChips
              filePaths={filePaths}
              folderPaths={state.folderPaths}
              imageThumbs={state.imageThumbs}
              deferredPreviewPaths={state.deferredPreviewPaths}
              onPreview={(path) => state.allowAttachmentPreviews([path])}
              onRemove={(path) => {
                pastes.cancelSend()
                state.removeAttachment(path)
              }}
              pastes={pastes}
              onReplaceImage={state.replaceImageAttachment}
            />
          )}
          <ComposerCard
            suggestion={
              !readOnly &&
              !hero && (
                <NextPromptBar
                  offer={canCompleteSuggestion ? state.nextPrompt : null}
                  replies={replies}
                  capability={nextPrompt}
                  session={modelSession}
                  idle={!streaming && !state.hasEditorContent && !hasFiles}
                  editorRef={state.ref}
                  onAct={actions.actOnNextPrompt}
                />
              )
            }
            editor={
              readOnly ? (
                <ReadOnlyConversationNotice
                  activitySource={activitySource}
                  slackThread={slackThread}
                  action={readOnlyNotice?.action}
                  secondary={readOnlyNotice?.secondary}
                />
              ) : (
                <ComposerEditor
                  hero={hero}
                  streaming={streaming}
                  hasEditorContent={state.hasEditorContent}
                  canCompleteSuggestion={canCompleteSuggestion && !state.nextPrompt}
                  hasNextPrompt={canCompleteSuggestion && Boolean(state.nextPrompt)}
                  displayedPlaceholder={
                    (canCompleteSuggestion && state.nextPrompt?.text) || state.displayedPlaceholder
                  }
                  placeholderRef={state.placeholderRef}
                  editorRef={state.ref}
                  {...editorEvents(state, mentions, slash, actions)}
                />
              )
            }
            attach={
              <ComposerAttachmentMenu
                extraItems={sources.items}
                open={state.attachmentMenuOpen}
                onOpenChange={state.setAttachmentMenuOpen}
                {...{ readOnly, hero, onImportSession }}
                localSessionsBySource={state.localSessionsBySource}
                localSessionsLoading={state.localSessionsLoading}
                localSessionsError={state.localSessionsError}
                onOpenSource={actions.ensureLocalSessions}
                onAttachSession={actions.attachSession}
                onSelectAttachment={actions.selectAttachment}
                onSelectFolderAttachment={actions.selectFolderAttachment}
              />
            }
            tools={
              <>
                {picker && (
                  <ModelSelector
                    control={withEngine(picker, runtimeControl, setAgentMenuOpen)}
                    provider={runtimeControl?.value?.provider}
                    disabled={readOnly || Boolean(modelLocked)}
                    disabledHint={modelLocked}
                    inComposer
                  />
                )}
                {runtimeControl && (
                  <ComposerPlan
                    {...{ control: runtimeControl, picker, open: agentMenuOpen }}
                    onOpen={() => setAgentMenuOpen(true)}
                  />
                )}
                <ComposerSecondaryControls
                  {...{ credentialSelector, bypassControl, runtimeControl }}
                  agentMenuOpen={agentMenuOpen}
                  setAgentMenuOpen={setAgentMenuOpen}
                />
                {!readOnly && hasPayload && state.readText().trim() && (
                  <CopyPromptLinkButton
                    input={{ prompt: state.readText(), teamId: mentionScope?.teamId }}
                    ariaLabel={t('Copy request link')}
                  />
                )}
                <MachineRamStatus {...machine} />
                {modelSession && !readOnly && (
                  <span className="ml-auto flex items-center gap-1">
                    <NativeToolsProof session={modelSession} config={modelControl.data} />
                    <ComposerContext {...{ runtimeState, modelControl }} />
                  </span>
                )}
              </>
            }
            send={
              <ComposerSendControls
                runtimeCanCancel={runtimeCanCancel}
                canSteer={steersOnSend}
                canSendNow={canSendNow}
                {...{ executing, hero, readOnly, slackThread }}
                hasQueueablePayload={hasPayload}
                preparing={pastes.waiting}
                sendDisabled={sendDisabled}
                sendBlockedReason={
                  pastes.failed
                    ? t('Could not attach files')
                    : (agentSendBlock ?? runtimeSendBlock ?? memoryHold.reason ?? retirement.reason)
                }
                onConnectAgent={runtimeControl?.onConnectAgent}
                onSubmit={() => actions.submit()}
                onSendNow={actions.submitNow}
                onQueue={() => actions.submit('queue')}
                onStop={onStop}
                voice={{
                  editor: state.ref,
                  teamId: mentionScope?.teamId,
                  draftKey: readOnly ? undefined : draftKey,
                  conversationLabel,
                  visible: voiceVisible,
                  onOpenConversation,
                  supportsNativeAudio: modelSupportsNativeAudio(picker?.data),
                  onAttachFile: (path) =>
                    state.setFilePaths((prev) => (prev.includes(path) ? prev : [...prev, path])),
                }}
                quickSend={
                  <QuickSendKeycaps
                    canSendNow={canSendNow}
                    hasNextPending={hasNextPending}
                    sendDisabled={sendDisabled || pastes.waiting}
                    hasPayload={!isEmpty || hasFiles}
                    onSendNow={actions.submitNow}
                    onSendAndNext={actions.submitAndNext}
                  />
                }
              />
            }
          />
        </div>
        {actions.secretDialog}
      </div>
    </div>
  )
}
