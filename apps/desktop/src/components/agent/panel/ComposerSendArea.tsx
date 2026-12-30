// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n'
import { QuotaScheduleMenu } from '../../../mexerica/quota-schedule/QuotaSchedule'
import { QuickSendKeycaps } from '../../../mexerica/quick-send/QuickSendKeycaps'
import { modelSupportsNativeAudio } from '../../../mexerica/voice/nativeAudio'

import { ComposerSendControls } from './composerControls'

import type { ComposerProps, useComposer } from './useComposer'

export function ComposerSendArea({
  props,
  composer,
}: {
  props: ComposerProps
  composer: ReturnType<typeof useComposer>
}) {
  const {
    onStop,
    slackThread,
    executing = false,
    runtimeControl,
    mentionScope,
    draftKey,
    conversationLabel,
    voiceVisible,
    onOpenConversation,
  } = props
  const {
    runtimeCanCancel,
    steersOnSend,
    canSendNow,
    hero,
    readOnly,
    hasPayload,
    pastes,
    sendDisabled,
    agentSendBlock,
    runtimeSendBlock,
    memoryHold,
    retirement,
    actions,
    state,
    picker,
    canScheduleText,
    quotaSchedule,
    isEmpty,
    hasFiles,
    hasNextPending,
  } = composer

  return (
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
        <>
          {quotaSchedule.offer && hasPayload && (
            <QuotaScheduleMenu
              resetAt={quotaSchedule.offer.resetAt}
              disabled={
                !canScheduleText ||
                quotaSchedule.saving ||
                isEmpty ||
                Boolean(pastes.items.length) ||
                actions.hasSecretDraft
              }
              onSchedule={() => actions.submit('quotaSchedule')}
            />
          )}
          <QuickSendKeycaps
            canSendNow={canSendNow}
            hasNextPending={hasNextPending}
            sendDisabled={sendDisabled || pastes.waiting}
            hasPayload={!isEmpty || hasFiles}
            onSendNow={actions.submitNow}
            onSendAndNext={actions.submitAndNext}
          />
        </>
      }
    />
  )
}
