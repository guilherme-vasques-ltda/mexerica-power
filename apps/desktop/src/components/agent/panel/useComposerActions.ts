/* eslint-disable max-lines -- the file was at the limit; citations add hasExtraContent */
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect } from 'react'

import { api } from '../../../api'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n/index.ts'
import { attachHere } from '../../../mexerica/computer/attachHere'
import { keyboardSendMode } from '../../../mexerica/composer-send/mode.ts'
import { readComposerSendKeyMode } from '../../../mexerica/composer-send/preference.ts'
import { useHeldEnter } from '../../../mexerica/composer-send/useHeldEnter'
import { canInsertNextPrompt, useNextPromptActions } from '../../../mexerica/next-prompt/offer'
import { usePastedSecretGuard } from '../../../mexerica/paste-secret/usePastedSecretGuard'
import { usePhraseCompletion } from '../../../mexerica/phrase-complete/usePhraseCompletion'
import { runSendAndNext } from '../../../mexerica/quick-send/nextPendingConversation'
import { handleQuickSendKeyDown } from '../../../mexerica/quick-send/shortcuts'
import { askInConversation } from '../../../mexerica/show-on-screen/askInConversation'
import { registerComposerTarget } from '../../../mexerica/show-on-screen/composerTarget'
import { toast } from '../../ui/toast'

import { dropAttachmentPaths } from './composerClipboard'
import { handleComposerKeyDown } from './composerKeyDown'
import {
  handleComposerPasteText,
  insertImageRefs,
  insertMentionIntoEditor,
  insertTextIntoEditor,
} from './composerSerialize'
import { useComposerPaste } from './useComposerPaste'
import { useComposerRecall } from './useComposerRecall'
import { useComposerSeed } from './useComposerSeed'
import { useComposerSubmit } from './useComposerSubmit.ts'

import type { LocalAgentSessionInfo, LocalSessionSource } from '../../../api'
import type { AgentMessageMention } from '../../../api/agent-types'
import type { ComposerSend, ComposerSendMode } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import type { AgentPromptSeed } from './model'
import type { ComposerState } from './useComposerState'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

export function useComposerActions(
  state: ComposerState,
  {
    draftKey,
    conversationLabel,
    readOnly,
    sendBlocked = false,
    sendBlockedReason,
    composeOutgoing,
    onClearExtra,
    canSendNow = false,
    hasNextPending = false,
    clearStoredDraft,
    streaming,
    onWrite,
    onSend,
    onLocalCommand,
    onSendFirstQueued,
    pendingSeed,
    onSeedConsumed,
    dropRegisterRef,
    recall,
  }: {
    draftKey?: string
    conversationLabel?: string
    readOnly: boolean
    sendBlocked?: boolean
    sendBlockedReason?: string | null
    composeOutgoing?: (text: string) => string
    onClearExtra?: (key?: string) => void
    canSendNow?: boolean
    hasNextPending?: boolean
    clearStoredDraft: () => void
    streaming: boolean
    /** The person edited the draft, which holds text. */
    onWrite?: () => void
    onSend: ComposerSend
    onLocalCommand?: (text: string, attachments: number) => boolean | null
    onSendFirstQueued?: () => void
    pendingSeed?: AgentPromptSeed | null
    onSeedConsumed?: () => void
    dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
    recall?: ComposerRecall
  },
) {
  const pastes = useComposerPaste(state, draftKey, readOnly, attachPaths, sendWaiting)
  const recalls = useComposerRecall(state, readOnly, recall, pastes.hasPending)
  const secretGuard = usePastedSecretGuard(state.ref, state.syncEmpty, draftKey)

  function clearDraft() {
    state.clearEditor()
    state.setFilePaths([])
    state.setFolderPaths(new Set())
    secretGuard.clearPending()
    clearStoredDraft()
    onClearExtra?.()
  }

  function insertMention(url: string, opts?: { appendToEnd?: boolean }) {
    const el = state.ref.current

    if (!el) return
    insertMentionIntoEditor(el, url, opts)
    state.syncEmpty()
  }

  const addFiles = useStableCallback((paths: string[], marker?: HTMLElement) => {
    const el = state.ref.current
    const attached = state.readFilePaths()

    state.setFilePaths((prev) => Array.from(new Set([...prev, ...paths])))
    if (el && insertImageRefs(el, attached, paths, marker)) state.syncEmpty()
  })

  function insertText(
    text: string,
    opts?: { appendToEnd?: boolean; mentions?: AgentMessageMention[] },
  ) {
    const el = state.ref.current

    if (!el || !text) return
    insertTextIntoEditor(el, text, opts)
    state.syncEmpty()
  }

  const phrases = usePhraseCompletion(state, !readOnly)

  useComposerSeed(state, {
    readOnly,
    sendBlocked,
    streaming,
    pendingSeed,
    onSend,
    onSeedConsumed,
    clearDraft,
    insertText,
    insertMention,
  })

  const rawSubmit = useComposerSubmit({
    state,
    draftKey,
    readOnly,
    sendBlocked,
    composeOutgoing,
    onClearExtra,
    onSend: phrases.learning(onSend),
    onLocalCommand,
    hold: secretGuard.hold,
    waitForPaste: pastes.defer,
    clearDraft,
  })

  function sendWaiting(mode?: ComposerSendMode) {
    return rawSubmit(mode)
  }

  const submit = (mode?: ComposerSendMode) => {
    Promise.resolve(rawSubmit(mode ?? keyboardSendMode(readComposerSendKeyMode()))).catch(() => {})
  }
  const heldEnter = useHeldEnter({
    sendBlocked,
    reason: sendBlockedReason,
    draftKey,
    draft: () => {
      const text = state.readText()
      const files = state.readFilePaths()

      return text.trim() || files.length > 0
        ? JSON.stringify([draftKey, text, files, [...state.folderPaths]])
        : null
    },
    send: submit,
  })

  async function selectFile() {
    if (readOnly || !attachHere()) return
    try {
      const nextPaths = await api.selectLocalFile()

      state.allowAttachmentPreviews(nextPaths)
      addFiles(nextPaths)
    } catch {
      toast.error(t('Could not open file picker'))
    }
  }
  function selectAttachment() {
    state.setAttachmentMenuOpen(false)
    void selectFile()
  }
  async function selectFolder() {
    if (readOnly) return
    try {
      const nextPaths = await api.selectLocalFolder()

      if (nextPaths.length === 0) return
      state.setFilePaths((prev) => Array.from(new Set([...prev, ...nextPaths])))
      state.setFolderPaths((prev) => new Set([...prev, ...nextPaths]))
    } catch (err) {
      toast.apiError(t('Could not open folder picker'), err)
    }
  }
  function selectFolderAttachment() {
    state.setAttachmentMenuOpen(false)
    void selectFolder()
  }

  function attachSession(session: LocalAgentSessionInfo) {
    if (readOnly) return
    state.setAttachmentMenuOpen(false)
    state.setFilePaths((prev) => Array.from(new Set([...prev, session.path])))
  }

  const ensureLocalSessions = useCallback(
    (source: LocalSessionSource) => {
      if (state.localSessionsLoading[source]) return
      state.setLocalSessionsLoading((prev) => ({ ...prev, [source]: true }))
      state.setLocalSessionsError((prev) => ({ ...prev, [source]: undefined }))
      api
        .listLocalAgentSessions(source)
        .then((sessions) => {
          state.setLocalSessionsBySource((prev) => ({ ...prev, [source]: sessions }))
        })
        .catch((err: unknown) => {
          state.setLocalSessionsError((prev) => ({
            ...prev,
            [source]: err instanceof Error ? err.message : String(err),
          }))
        })
        .finally(() => {
          state.setLocalSessionsLoading((prev) => ({ ...prev, [source]: false }))
        })
    },
    [state],
  )

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (phrases.onKeyDown(e)) return
    handleComposerKeyDown(e, state, {
      readOnly,
      sendBlocked,
      allowLocalCommand: Boolean(onLocalCommand),
      recallsOnKeyDown: recalls.onKeyDown,
      insertText,
      submit,
      onBlocked: (held) => heldEnter.hold(held),
      onNextPrompt: (insert) =>
        state.nextPrompt ? actOnNextPrompt(state.nextPrompt, insert) : false,
      onQuickSendKeyDown: (event, queueOnly) =>
        handleQuickSendKeyDown(event, {
          composing: state.composingRef.current,
          readOnly,
          sendBlocked,
          hasPayload: !(state.isEmpty && state.filePaths.length === 0) || pastes.hasPending(),
          canSendNow,
          allowSendNowShortcut: !queueOnly,
          hasNextPending,
          onSendNow: () => submit('steer'),
          onSendAndNext: () => runSendAndNext(() => rawSubmit(queueOnly ? 'queue' : undefined)),
        }),
      onSendFirstQueued: pastes.hasPending() ? undefined : onSendFirstQueued,
    })
  }

  const applyNextPrompt = useNextPromptActions(state.nextPrompt, () =>
    canInsertNextPrompt(
      state.readText(),
      state.filePaths.length,
      !state.canCompleteSuggestion ||
        state.ref.current === null ||
        sendBlocked ||
        Boolean(composeOutgoing) ||
        Boolean(pendingSeed) ||
        secretGuard.hasSecretDraft,
      state.composingRef.current,
    ),
  )

  function actOnNextPrompt(
    offer: NonNullable<typeof state.nextPrompt>,
    insert: boolean,
    text = offer.text,
  ) {
    return applyNextPrompt(offer, insert ? () => insertText(text) : undefined)
  }
  function attachPaths(paths: string[], marker?: HTMLElement) {
    if (paths.length === 0) return
    addFiles(paths, marker)
    void api
      .attachmentDirectoryPaths(paths)
      .then((dirs) => {
        if (dirs.length > 0) state.setFolderPaths((prev) => new Set([...prev, ...dirs]))
      })
      .catch(() => {})
  }

  useEffect(() => {
    if (!dropRegisterRef) return
    const handler = readOnly
      ? null
      : (dt: DataTransfer) => {
          if (!attachHere()) return
          void dropAttachmentPaths(dt)
            .then(attachPaths)
            .catch((err: unknown) => toast.apiError(t('Could not attach files'), err))
        }

    dropRegisterRef.current = handler

    return () => {
      if (dropRegisterRef.current === handler) dropRegisterRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropRegisterRef, readOnly])

  const destination = useStableCallback(() =>
    readOnly || !draftKey
      ? null
      : { key: draftKey, label: conversationLabel ?? t('New conversation') },
  )
  const ask = useStableCallback((key: string, path: string, text: string) =>
    askInConversation(key, path, text, {
      destination,
      send: sendBlocked ? null : onSend,
      addToDraft: () => {
        attachPaths([path])
        insertText(text, { appendToEnd: true })
      },
    }),
  )

  useEffect(
    () =>
      registerComposerTarget({
        destination,
        ask,
        active: () => {
          const el = state.ref.current

          if (!el || el.closest('.invisible')) return false
          if (typeof getComputedStyle !== 'function') return true
          const style = getComputedStyle(el)

          return style.visibility !== 'hidden' && style.display !== 'none'
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [destination, ask],
  )

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (readOnly) {
      e.preventDefault()

      return
    }
    if (
      e.clipboardData.files.length > 0 ||
      Array.from(e.clipboardData.items).some((item) => item.kind === 'file')
    ) {
      e.preventDefault()
      if (attachHere()) pastes.paste(e.clipboardData)

      return
    }

    const raw = e.clipboardData.getData('text/plain')

    if (!raw) return
    e.preventDefault()
    pastes.cancelSend()
    const remaining = secretGuard.onPaste(raw)

    if (!remaining) return
    if (state.ref.current) handleComposerPasteText(state.ref.current, remaining)
    state.syncEmpty()
  }

  return {
    pastes,
    onEdit: () => {
      pastes.edited()
      heldEnter.edited()
      if (state.readText().trim()) onWrite?.()
    },
    takeBack: recalls.takeBack,
    submit,
    holdingEnter: heldEnter.holding,
    submitNow: () => submit('steer'),
    submitAndNext: () =>
      runSendAndNext(() => rawSubmit(keyboardSendMode(readComposerSendKeyMode()))),
    secretDialog: secretGuard.dialog,
    secretChips: secretGuard.chips,
    hasSecretDraft: secretGuard.hasSecretDraft,
    actOnNextPrompt,
    selectAttachment,
    selectFolderAttachment,
    attachSession,
    ensureLocalSessions,
    onKeyDown,
    onPaste,
  }
}
