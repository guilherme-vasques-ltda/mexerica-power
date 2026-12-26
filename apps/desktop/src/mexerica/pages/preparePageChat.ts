import { openBotChannel } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { t } from '../../i18n'

import type { PageOrigin } from '../../../shared/mexerica/pages'
import type { OpenConversation } from './TalkToBot'

export async function preparePageChat(
  { teamId, botId, artifactId }: PageOrigin,
  title: string,
  bytes: Uint8Array,
  onOpenConversation: OpenConversation,
  comment?: { text: string; screenshot: ArrayBuffer; current: () => boolean },
) {
  const files = [
    { name: `${artifactId}.html`, type: 'text/html', bytes: new Uint8Array(bytes).buffer },
  ]

  if (comment)
    files.push({ name: `${artifactId}.png`, type: 'image/png', bytes: comment.screenshot })
  const filePaths = await window.api.savePastedAttachments({ files })

  if (filePaths.length !== files.length) throw new Error('Incomplete page attachments')
  if (comment && !comment.current()) return false

  return new Promise<boolean>((resolve) =>
    openBotChannel(
      teamId,
      botId,
      (key) => {
        if (comment && !comment.current()) return resolve(false)
        const chatId = key.replace(/^agent-session:/u, '')

        seedChannelComposer(
          chatId,
          t('About the page “{title}” ({id}): ', { title, id: artifactId }) + (comment?.text ?? ''),
          { append: true, filePaths },
        )
        setSidebarMode(teamId, 0)
        resolve(true)
        onOpenConversation(chatId, teamId)
      },
      () => resolve(false),
    ),
  )
}
