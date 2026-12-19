// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

import {
  needsVoiceSubscription,
  planAllowsVoice,
  voiceSubscriptionToast,
} from '../../components/agent/panel/voiceSubscription'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'

import { prewarmDictation } from './dictationPrewarm'
import {
  cancelDictationSession,
  getDictationSessionSnapshot,
  registerDictationPresenter,
  startDictationSession,
  stopDictationSession,
  subscribeDictationSession,
} from './dictationSession'
import {
  useDictationTranscriber,
  useOwnKeyDictation,
  usePersonalDictation,
} from './use-dictation-transcriber'

import type { VoicePhase } from '../../components/agent/panel/useVoiceDictation'

export type PersistentDictationOptions = {
  ownerKey: string
  draftKey: string
  label: string
  teamId?: string
  visible: boolean
  supportsNativeAudio?: boolean
  onOpenConversation?: () => void
  onText: (text: string) => void
  onAttachFile?: (filePath: string) => void
  onSend: () => void
}

/**
 * Connects a composer instance to the global persistent dictation session.
 * A recording survives tab/conversation switches and strictly delivers to its
 * originating conversation.
 */
export function usePersistentDictation({
  ownerKey,
  draftKey,
  label,
  teamId,
  visible,
  supportsNativeAudio = false,
  onOpenConversation,
  onText,
  onAttachFile,
  onSend,
}: PersistentDictationOptions) {
  const user = useCurrentUser()
  const role = useTeamRole(teamId)
  const transcribe = useDictationTranscriber()
  const ownKey = useOwnKeyDictation()
  const personal = usePersonalDictation()
  const snapshot = useSyncExternalStore(
    subscribeDictationSession,
    getDictationSessionSnapshot,
    getDictationSessionSnapshot,
  )

  const canSubscribeRef = useRef(true)
  const onTextRef = useRef(onText)
  const onAttachFileRef = useRef(onAttachFile)
  const onSendRef = useRef(onSend)
  const onOpenRef = useRef(onOpenConversation)
  const labelRef = useRef(label)

  useEffect(() => {
    canSubscribeRef.current = role === undefined || role === 'ADMINISTRATOR'
  }, [role])

  useEffect(() => {
    onTextRef.current = onText
    onAttachFileRef.current = onAttachFile
    onSendRef.current = onSend
    onOpenRef.current = onOpenConversation
    labelRef.current = label
  }, [onText, onAttachFile, onSend, onOpenConversation, label])

  useEffect(() => {
    return registerDictationPresenter(ownerKey, {
      draftKey,
      visible,
      insertText: (text) => onTextRef.current(text),
      attachFile: (filePath) => onAttachFileRef.current?.(filePath),
      send: () => onSendRef.current(),
    })
  }, [ownerKey, draftKey, visible])

  const available = Boolean(teamId) || personal.offered
  const isOwnerActive = snapshot.phase !== 'idle' && snapshot.target?.ownerKey === ownerKey
  const canAttachAudio = Boolean(supportsNativeAudio && onAttachFile)

  const phase: VoicePhase = !isOwnerActive
    ? { kind: 'idle' }
    : snapshot.phase === 'recording'
      ? { kind: 'recording', startedAt: snapshot.startedAt ?? 0 }
      : { kind: 'transcribing' }

  const start = useCallback(async () => {
    if (!teamId && !personal.offered) return
    await startDictationSession({
      target: {
        ownerKey,
        draftKey,
        label: labelRef.current,
        teamId,
        supportsNativeAudio: canAttachAudio,
        open: onOpenRef.current ? () => onOpenRef.current?.() : undefined,
      },
      canSubscribe: canSubscribeRef.current,
      transcribe,
      checkCanStart: async () => {
        const personalHeld = teamId ? null : await personal.held()

        if (personalHeld) {
          toast.info(t('Voice input'), personalHeld)

          return false
        }
        if (
          teamId &&
          needsVoiceSubscription(teamId) &&
          !(await ownKey()) &&
          !(await planAllowsVoice(teamId))
        ) {
          voiceSubscriptionToast(teamId, canSubscribeRef.current)

          return false
        }

        return true
      },
    })
  }, [ownerKey, draftKey, teamId, canAttachAudio, personal, ownKey, transcribe])

  const stop = useCallback((options?: { send?: boolean }) => {
    stopDictationSession({ send: options?.send, mode: 'transcribe' })
  }, [])

  const stopAndAttachAudio = useCallback(() => {
    if (!canAttachAudio) return
    stopDictationSession({ mode: 'attach' })
  }, [canAttachAudio])

  const cancel = useCallback(() => {
    cancelDictationSession()
  }, [])

  const toggle = useCallback(() => {
    if (isOwnerActive && snapshot.phase === 'recording') stop()
    else if (snapshot.phase === 'idle') void start()
  }, [isOwnerActive, snapshot.phase, start, stop])

  const prewarm = useCallback(() => {
    prewarmDictation(user?.id)
  }, [user?.id])

  return {
    phase,
    elapsedMs: isOwnerActive ? snapshot.elapsedMs : 0,
    levels: isOwnerActive ? snapshot.levels : [],
    available,
    isOwnerActive,
    canAttachAudio,
    start,
    stop,
    stopAndAttachAudio,
    cancel,
    toggle,
    prewarm,
  }
}
