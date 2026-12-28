import { openBotChannel } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { t } from '../../i18n'
import { privateDestination } from '../chat/private-bot'

import type { PageOrigin } from '../../../shared/mexerica/pages'
import type { OpenConversation } from './TalkToBot'

export async function preparePageChat(
  { teamId, botId, artifactId }: PageOrigin,
  title: string,
  bytes: Uint8Array,
  onOpenConversation: OpenConversation,
  userId: string,
  comment?: {
    text: string
    screenshot: ArrayBuffer | ArrayBuffer[]
    current: () => boolean
    verify: () => Promise<boolean>
  },
) {
  if (comment && !comment.current()) return false
  const chatId = await new Promise<string | null>((resolve) =>
    openBotChannel(
      teamId,
      botId,
      (key) => resolve(key.replace(/^agent-session:/u, '')),
      () => resolve(null),
    ),
  )

  if (!chatId || (comment && !comment.current())) return false
  const { id, files } = await window.api.mexericaStagePage(artifactId, bytes, comment?.screenshot)
  let attached = false

  try {
    if (comment && !comment.current()) return false
    const count = Array.isArray(comment?.screenshot) ? comment.screenshot.length : comment ? 1 : 0

    if (files.length !== count + 1) throw new Error('Incomplete page attachments')
    if (comment && !(await comment.verify())) throw new Error('Page changed')
    const destination = await privateDestination(teamId, userId, chatId)

    if (comment && !comment.current()) return false
    if (destination !== botId) throw new Error('Private chat unavailable')
    seedChannelComposer(
      chatId,
      t('About the page “{title}” ({id}): ', { title, id: artifactId }) + (comment?.text ?? ''),
      { append: true, filePaths: files },
    )
    attached = true
    setSidebarMode(teamId, 0)
    onOpenConversation(chatId, teamId)

    return true
  } finally {
    await window.api.mexericaFinishPage(id, attached)
  }
}
