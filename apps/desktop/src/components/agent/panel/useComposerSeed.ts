// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { useLayoutEffect } from 'react'

import type { AgentMessageMention } from '../../../api/agent-types'
import type { CloudSetupHandoffPart } from '../../../mexerica/cloud-setup-handoff.ts'
import type { AgentPromptSeed } from './model'
import type { ComposerState } from './useComposerState'

type InsertInto = (
  text: string,
  opts?: { appendToEnd?: boolean; mentions?: AgentMessageMention[] },
) => void

/** Seeds the editor when a row link is "Open in chat"'d, or sends the seed outright. */
export function useComposerSeed(
  state: ComposerState,
  {
    readOnly,
    sendBlocked,
    streaming,
    hasExtraDraft,
    pendingSeed,
    onSend,
    onSeedConsumed,
    clearDraft,
    insertText,
    insertMention,
  }: {
    readOnly: boolean
    sendBlocked: boolean
    streaming: boolean
    hasExtraDraft?: () => boolean
    pendingSeed?: AgentPromptSeed | null
    onSend: (
      text: string,
      filePaths: string[],
      mentions?: undefined,
      options?: { handoff?: CloudSetupHandoffPart },
    ) => boolean | Promise<boolean>
    onSeedConsumed?: () => void
    clearDraft: () => void
    insertText: InsertInto
    insertMention: InsertInto
  },
) {
  useLayoutEffect(() => {
    if (!pendingSeed) return
    if (readOnly) return
    if (pendingSeed.autoSend && (streaming || sendBlocked)) return
    const frame = requestAnimationFrame(() => {
      if (state.seedAlreadySeen(pendingSeed.nonce)) return
      if (pendingSeed.onlyIfEmpty) {
        const editor = state.ref.current

        if (
          !editor ||
          streaming ||
          state.readText() ||
          state.readFilePaths().length > 0 ||
          state.composingRef.current ||
          hasExtraDraft?.()
        ) {
          editor?.focus({ preventScroll: true })
        } else {
          insertText(pendingSeed.text, { appendToEnd: true })
        }
        onSeedConsumed?.()

        return
      }
      const seedFiles = pendingSeed.filePaths ?? []
      const addSeedFiles = () => {
        if (seedFiles.length === 0) return
        if (pendingSeed.deferAttachmentPreview) state.addDeferredFiles(seedFiles)
        else state.setFilePaths((prev) => Array.from(new Set([...prev, ...seedFiles])))
      }

      if (pendingSeed.autoSend) {
        // A refused auto-send lands in the editor instead, for the user to send
        // once whatever refused it is ready — it is never retried on its own.
        const finish = (accepted: boolean) => {
          if (accepted) clearDraft()
          else {
            addSeedFiles()
            insertText(pendingSeed.text, {
              appendToEnd: true,
              ...(pendingSeed.mentions?.length ? { mentions: pendingSeed.mentions } : {}),
            })
          }
          onSeedConsumed?.()
        }
        const accepted = onSend(pendingSeed.text, seedFiles, undefined, {
          handoff: pendingSeed.handoff,
        })

        if (typeof accepted === 'boolean') finish(accepted)
        else void accepted.then(finish)

        return
      }
      if (pendingSeed.replace) {
        state.clearEditor()
      }
      addSeedFiles()
      if (pendingSeed.text) {
        if (pendingSeed.mode === 'mention') {
          insertMention(pendingSeed.text, { appendToEnd: true })
        } else {
          insertText(pendingSeed.text, {
            appendToEnd: true,
            ...(pendingSeed.mentions?.length ? { mentions: pendingSeed.mentions } : {}),
          })
        }
      }
      onSeedConsumed?.()
    })

    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSeed, readOnly, streaming, sendBlocked])
}
