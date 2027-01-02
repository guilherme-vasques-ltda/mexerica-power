import { api } from '../../api.ts'
import { fromPersistedMessages } from '../../components/agent/panel/persistence.ts'
import {
  anchorDownloadGroups,
  transferIsGone,
} from '../../components/agent/panel/transferDownloads.ts'
import { channelFiles } from '../../components/channels/postFiles.ts'
import { exportName } from '../drive/EditorDraft.ts'

import { conversationText } from './conversationText.ts'

import type { AgentPersistedMessage } from '../../api'
import type { FileTransferGroup } from '../../types'
import type { SentFiles } from './conversationText.ts'

const PAGE = 100

/** Every message, not only the ones on screen. A page that fails fails the whole read. */
async function readAll(teamId: string, sessionId: string) {
  const detail = await api.agentGetConversation(sessionId, teamId, {
    tail: PAGE,
    runtimeState: 'omit',
  })
  const pages = [detail.messages]
  let before = detail.messagesFirstIndex ?? 0

  while (before > 0) {
    const page = await api.agentGetConversationMessages(sessionId, { before, limit: PAGE }, teamId)

    pages.unshift(page.messages)
    if (page.firstIndex >= before) throw new Error('The conversation stopped short')
    before = page.firstIndex
  }

  return { detail, messages: pages.flat() }
}

const namesIn = (groups: readonly FileTransferGroup[]) =>
  groups.flatMap((group) => group.files.map((file) => file.fileName))

/** A file that expired, or that this reader may not open, has no name to give. */
const orGone =
  <T>(value: T) =>
  (error: unknown) => {
    if (transferIsGone(error)) return value
    throw error
  }

/** A chat's posts name the files they carry. */
async function filesInPosts(teamId: string, channelId: string, messages: AgentPersistedMessage[]) {
  const sent = new Map<string, string[]>()

  for (const message of messages)
    for (const groupId of channelFiles(message).downloads) {
      const group = await api
        .fileTransferResolve({ teamId, groupId, channelId })
        .catch(orGone(null))

      if (group) sent.set(message.id, [...(sent.get(message.id) ?? []), ...namesIn([group])])
    }

  return sent
}

/** An Agent's own conversation lists its files apart, each under the reply it came with. */
async function filesInTask(teamId: string, sessionId: string, messages: AgentPersistedMessage[]) {
  const { groups } = await api
    .fileTransferListDownloads({ teamId, sessionId })
    .catch(orGone({ groups: [] as FileTransferGroup[] }))

  return new Map(
    [...anchorDownloadGroups(fromPersistedMessages(messages), groups)].map(([id, own]) => [
      id,
      namesIn(own),
    ]),
  )
}

/** Asks where to save the conversation and writes it there; false when the person gave up. */
export async function downloadConversation(teamId: string, sessionId: string): Promise<boolean> {
  const { detail, messages } = await readAll(teamId, sessionId)
  const files = detail.kind === 'channel' ? filesInPosts : filesInTask
  const sent: SentFiles = await files(teamId, sessionId, messages)
  const name = exportName(detail.title).replace(/\.md$/, '.txt')

  return (await api.saveTextFile(name, conversationText(detail, messages, sent))).saved
}
