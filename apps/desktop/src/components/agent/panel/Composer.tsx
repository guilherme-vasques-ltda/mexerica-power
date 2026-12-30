// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../../i18n'
import { withEngine } from '../../../mexerica/chat/chatEngine'
import { ComposerCard } from '../../../mexerica/chat/ComposerCard'
import { QuotaScheduleStrip } from '../../../mexerica/quota-schedule/QuotaSchedule'
import { ComposerContext } from '../../../mexerica/chat/ChatContextStatus'
import { RenewalQuestion } from '../../../mexerica/compact/RenewalQuestion'
import { NativeToolsProof } from '../../../mexerica/chat/NativeToolsProof'
import { NextPromptBar } from '../../../mexerica/next-prompt/NextPromptBar'
import { MachineRamStatus } from '../../../mexerica/machine-memory/MachineRamStatus'
import { CopyPromptLinkButton } from '../../../mexerica/prompt-link/CopyPromptLinkButton'
import { CitationChipsList } from '../../../mexerica/citations/CitationChip'

import { AttachmentChips } from './composerAttachments'
import { ComposerEditor, ComposerSecondaryControls } from './composerControls'
import { editorEvents } from './composerEditorEvents'
import { ComposerAttachmentMenu } from './composerMenus'
import { ComposerOverlays } from './ComposerOverlays'
import { ComposerPlan } from './ComposerPlan'
import { ComposerSendArea } from './ComposerSendArea'
import { ModelSelector } from './ModelSelector'
import { OfflineComposeActions } from './offlineCompose'
import { ReadOnlyConversationNotice } from './ReadOnlyNotice'

import { useComposer } from './useComposer'
import type { ComposerProps } from './useComposer'

export function Composer(props: ComposerProps) {
  const {
    readOnlyNotice,
    activitySource,
    slackThread,
    bypassControl,
    onImportSession,
    nextPrompt,
    workspaceControl,
    outbox,
    runtimeState,
    credentialSelector,
    runtimeControl,
    modelSession,
    modelLocked,
    sidebar = false,
    conversationLabel,
    mentionScope,
    replies,
    queued,
    aboveStatus,
  } = props
  const composer = useComposer(props)
  const {
    streaming,
    runtimeSendBlock,
    modelControl,
    hero,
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
    pastes,
    hasPayload,
    canCompleteSuggestion,
    readOnly,
  } = composer

  return (
    <div className={clsx(hero && 'pt-5', !hero && (sidebar ? 'pb-2' : 'pb-3'))}>
      <RenewalQuestion sessionId={compact.sessionId} />
      <div className="relative w-full">
        {queued}
        {props.quotaScheduleScope && <QuotaScheduleStrip {...quotaSchedule} />}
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
                  <span className="ms-auto flex items-center gap-1 empty:hidden">
                    <NativeToolsProof session={modelSession} config={modelControl.data} />
                  </span>
                )}
              </>
            }
            send={<ComposerSendArea props={props} composer={composer} />}
          />
        </div>
        <div className="@container mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs text-secondary empty:hidden">
          {picker && (
            <ModelSelector
              control={withEngine(picker, runtimeControl, setAgentMenuOpen)}
              provider={runtimeControl?.value?.provider}
              disabled={readOnly || Boolean(modelLocked)}
              disabledHint={modelLocked}
              inComposer
            />
          )}
          {picker && !readOnly && (
            <ComposerContext
              sessionId={modelSession?.sessionId}
              runtimeState={modelSession ? runtimeState : undefined}
              modelControl={picker}
            />
          )}
        </div>
        {actions.secretDialog}
      </div>
    </div>
  )
}
