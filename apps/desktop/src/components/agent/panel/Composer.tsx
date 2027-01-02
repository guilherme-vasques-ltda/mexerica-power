// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../../i18n'
import { useBergaBoxMenus } from '../../../mexerica/berga/screen/useBergaBoxMenus'
import { ChatSlot } from '../../../mexerica/chat/ChatSlots'
import { ComposerCard } from '../../../mexerica/chat/ComposerCard'
import { NativeToolsProof } from '../../../mexerica/chat/NativeToolsProof'
import { CitationChipsList } from '../../../mexerica/citations/CitationChip'
import { RenewalQuestion } from '../../../mexerica/compact/RenewalQuestion'
import { ConversationMoveNotice } from '../../../mexerica/conversation-move/ConversationMoveNotice'
import { moveKey } from '../../../mexerica/conversation-move/moveStore'
import { ComposerAttachments } from '../../../mexerica/image-input/ComposerAttachments'
import { MachineRamStatus } from '../../../mexerica/machine-memory/MachineRamStatus'
import { NextPromptBar } from '../../../mexerica/next-prompt/NextPromptBar'
import { CopyPromptLinkButton } from '../../../mexerica/prompt-link/CopyPromptLinkButton'
import { QuickSendKeycaps } from '../../../mexerica/quick-send/QuickSendKeycaps'
import { modelSupportsNativeAudio } from '../../../mexerica/voice/nativeAudio'

import { ComposerEditor, ComposerSendControls } from './composerControls'
import { editorEvents } from './composerEditorEvents'
import { ComposerAttachmentMenu } from './composerMenus'
import { ComposerModelRow } from './ComposerModelRow'
import { ComposerOverlays } from './ComposerOverlays'
import { ComposerRuntimeControls } from './ComposerRuntimeControls'
import { OfflineComposeActions } from './offlineCompose'
import { ReadOnlyConversationNotice } from './ReadOnlyNotice'
import { useComposer } from './useComposer'

import type { ComposerProps } from './useComposer'

export function Composer(props: ComposerProps) {
  const {
    onStop,
    readOnlyNotice,
    activitySource,
    slackThread,
    bypassControl,
    voiceVisible,
    onOpenConversation,
    onImportSession,
    nextPrompt,
    workspaceControl,
    planControl,
    outbox,
    runtimeState,
    executing = false,
    credentialSelector,
    runtimeControl,
    modelSession,
    modelLocked,
    sidebar = false,
    draftKey,
    conversationLabel,
    mentionScope,
    replies,
    queued,
    aboveStatus,
    hint,
    controlsBelow = false,
  } = props
  const {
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
    pastes,
    hasPayload,
    sendDisabled,
    canCompleteSuggestion,
    readOnly,
  } = useComposer(props)
  // Without an AI menu the controls that move into it stay in the box.
  const { aiAnchor, plusItems, plusClosed } = useBergaBoxMenus(
    Boolean(picker) && picker?.data?.status !== 'unsupported',
  )

  const runtimeControls = (
    <ComposerRuntimeControls
      {...{ credentialSelector, bypassControl, runtimeControl, picker, agentMenuOpen }}
      setAgentMenuOpen={setAgentMenuOpen}
      menuAnchor={aiAnchor}
    />
  )
  const boxControls = (
    <>
      <MachineRamStatus {...machine} menuAnchor={aiAnchor} />
      {planControl}
    </>
  )

  return (
    <div className={clsx(hero && 'pt-5', !hero && (sidebar ? 'pb-2' : 'pb-3'))}>
      <RenewalQuestion sessionId={compact.sessionId} />
      <div className="relative w-full">
        {queued}
        <ChatSlot at="question" />
        {attachments.ui}
        {memoryHold.notice}
        {retirement.notice}
        {runtimeControl?.movable && (
          <ConversationMoveNotice
            moveId={moveKey(runtimeControl.teamId, runtimeControl.sessionId)}
            responding={runtimeState?.state === 'active'}
            onCancelled={() => state.ref.current?.focus()}
          />
        )}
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
          device={machine.device}
          reloadDevice={machine.reload}
          diskCovered={pressureHandoff.diskCovered}
          inFlow={Boolean(queued || pressureHandoff.banner)}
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
          <ComposerAttachments
            {...{ state, pastes }}
            picker={readOnly ? undefined : picker}
            locked={Boolean(modelLocked)}
          />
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
                  {...readOnlyNotice}
                />
              ) : (
                <ComposerEditor
                  conversationLabel={conversationLabel}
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
                extraItems={plusItems(sources.items)}
                open={state.attachmentMenuOpen}
                onOpenChange={state.setAttachmentMenuOpen}
                onOpenChangeComplete={plusClosed}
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
                {!readOnly && hint}
                {!controlsBelow && runtimeControls}
                {!readOnly && hasPayload && state.readText().trim() && (
                  <CopyPromptLinkButton
                    input={{ prompt: state.readText(), teamId: mentionScope?.teamId }}
                    ariaLabel={t('Copy request link')}
                  />
                )}
                {!controlsBelow && boxControls}
                {modelSession && !readOnly && (
                  <span className="ms-auto flex items-center gap-1 empty:hidden">
                    <NativeToolsProof session={modelSession} config={modelControl.data} />
                  </span>
                )}
              </>
            }
            send={
              <ComposerSendControls
                canSteer={steersOnSend}
                {...{ executing, hero, readOnly, slackThread, runtimeCanCancel, canSendNow }}
                hasQueueablePayload={hasPayload}
                preparing={pastes.waiting || actions.holdingEnter}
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
        <ComposerModelRow
          {...{ picker, runtimeControl, modelSession, modelLocked, runtimeState, readOnly }}
          openRuntimes={setAgentMenuOpen}
          menuAnchor={aiAnchor}
        >
          {controlsBelow && runtimeControls}
          {controlsBelow && boxControls}
        </ComposerModelRow>
        {actions.secretDialog}
      </div>
    </div>
  )
}
