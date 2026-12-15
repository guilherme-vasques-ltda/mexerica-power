import { t } from '../../../i18n/index.ts'
import { toast } from '../../ui/toast.ts'

import { runAttachmentDraft } from './attachmentDraft.ts'
import { fileNameFromPath } from './textUtils.ts'

import type { makeAttachmentTurn } from './attachments.ts'
import type { DispatchTurnCtx } from './dispatchTurn.ts'
import type { Message, Tab } from './model.ts'
import type { TransferUploadPart } from './parts.ts'

export async function prepareAttachmentTurn(
  ctx: DispatchTurnCtx,
  tab: Tab,
  baseMessages: Message[],
  draft: ReturnType<typeof makeAttachmentTurn>,
  filePaths: string[],
  trimmed: string,
) {
  const { currentUser, setTabs, syncTranscriptNow, tabsRef, teamId, uploadingTabsRef } = ctx
  const { id: tabId } = tab
  const { messageId, optimisticPart, buildUserMsg, runUpload } = draft
  let uploadPart: TransferUploadPart | TransferUploadPart[] | null = null
  let attachmentScope: string | undefined
  const individual =
    currentUser?.id &&
    typeof window.api.mexericaUploadAttachment === 'function' &&
    filePaths.length <= 20 &&
    new Set(filePaths.map((path) => fileNameFromPath(path).toLowerCase())).size === filePaths.length

  if (filePaths.length > 0) {
    // Mark the tab busy so a second send queues instead of racing the upload.
    uploadingTabsRef.current.add(tabId)
    // Surface the message + loading card before the (potentially slow) upload.
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? {
              ...t,
              messages: [
                ...baseMessages,
                buildUserMsg({
                  ...optimisticPart(),
                  ...(individual ? { draftId: messageId } : {}),
                }),
              ],
            }
          : t,
      ),
    )
    try {
      if (individual && currentUser?.id && teamId) {
        const result = await runAttachmentDraft({
          id: messageId,
          teamId,
          userId: currentUser.id,
          // A held first message's conversation is not on the server yet (MEP-796): team-scoped.
          sessionId: tab.unsaved || tab.stored === false ? undefined : tab.sessionId,
          paths: filePaths,
          changed: (part) =>
            setTabs((prev) =>
              prev.map((t) =>
                t.id === tabId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === messageId ? buildUserMsg(part) : m,
                      ),
                    }
                  : t,
              ),
            ),
        })

        uploadPart = result.parts
        attachmentScope = result.scope
        if (!result.parts.length && !trimmed) {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId ? { ...t, messages: t.messages.filter((m) => m.id !== messageId) } : t,
            ),
          )
          uploadingTabsRef.current.delete(tabId)

          return
        }
      } else uploadPart = await runUpload()
    } catch (err) {
      uploadingTabsRef.current.delete(tabId)
      // Patch the card to error against the latest tab state, then persist so
      // a reopened conversation doesn't show a stale uploading card.
      const current = tabsRef.current.find((t) => t.id === tabId)
      const patchedMessages = (current?.messages ?? []).map((m) =>
        m.id === messageId
          ? {
              ...m,
              parts: m.parts.map((p) =>
                p.type === 'transfer-upload'
                  ? {
                      ...p,
                      status: 'error' as const,
                      files: p.files.map((f) => ({ ...f, status: 'failed' })),
                    }
                  : p,
              ),
            }
          : m,
      )

      setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, messages: patchedMessages } : t)))
      if (current) syncTranscriptNow({ ...current, messages: patchedMessages })
      if (individual) toast.error(t('Upload failed'))
      else toast.apiError(t('Upload failed'), err)

      return
    }
    uploadingTabsRef.current.delete(tabId)
  }

  return { uploadPart, attachmentScope }
}
