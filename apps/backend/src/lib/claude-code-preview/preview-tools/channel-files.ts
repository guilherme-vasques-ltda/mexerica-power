import { resolveChannelFiles } from '@/lib/agent/channel-attachments'
import { resolveChannelDocuments } from '@/mexerica/doctext/turn-attachments'

import { placeOnConversationRuntime } from '../session-execution-state'

import type { AgentConversation } from '@/lib/agent/db'
import type { readChannelMessages } from '@/lib/agent/db/channels'

const FILES_NOTE =
  'Files posted with a message are already on this runtime at the paths listed with it: open them with your own tools.'
const DOCS_NOTE =
  'Documents listed under `documents` can be read directly with `read_document` without needing a runtime.'

/**
 * Puts the files posted with each message on this agent's runtime, as a
 * conversation's attachments are, and lists their local paths with it.
 */
export async function withFiles(
  channel: AgentConversation,
  self: AgentConversation,
  page: Awaited<ReturnType<typeof readChannelMessages>>,
) {
  if (!page.messages.some((message) => message.uploads)) return page
  let hasPlacedFiles = false
  let hasExtractedDocs = false
  const messages = await Promise.all(
    page.messages.map(async ({ uploads, ...message }) => {
      if (!uploads) return message
      const documents = channel.teamId
        ? (
            await Promise.all(
              uploads.map((groupId) =>
                resolveChannelDocuments({
                  teamId: channel.teamId!,
                  sessionId: self.sessionId,
                  groupId,
                  channel,
                }).catch(() => []),
              ),
            )
          ).flat()
        : []

      if (documents.length > 0) hasExtractedDocs = true
      try {
        const groups = await Promise.all(uploads.map((id) => resolveChannelFiles(channel, id)))
        const files = groups.flatMap((group) =>
          group.files.flatMap((file) =>
            file.downloadUrl && file.size != null
              ? [
                  {
                    name: file.fileName,
                    url: file.downloadUrl,
                    size: file.size,
                    ...(file.contentType ? { mimeType: file.contentType } : {}),
                  },
                ]
              : [],
          ),
        )
        const paths = await placeOnConversationRuntime(self, files, self.userId)

        hasPlacedFiles = true

        return {
          ...message,
          files: files.map((file, i) => ({ name: file.name, path: paths[i] })),
          ...(documents.length > 0 ? { documents } : {}),
        }
      } catch (error) {
        if (documents.length > 0) {
          return { ...message, documents }
        }

        return { ...message, filesError: error instanceof Error ? error.message : String(error) }
      }
    }),
  )
  const extraNote = [hasPlacedFiles ? FILES_NOTE : '', hasExtractedDocs ? DOCS_NOTE : '']
    .filter(Boolean)
    .join(' ')

  return {
    ...page,
    messages,
    note: [page.note, extraNote].filter(Boolean).join(' ') || undefined,
  }
}
