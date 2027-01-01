import { openInApp } from '../../app/workspace/openInApp'
import { openChatWithBot } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { privateDestination } from '../chat/private-bot'

const adding = new Set<string>()

/**
 * Puts the excerpt in the person's private chat as a draft. Nothing is sent. A second call for
 * the same draft, while the first is still opening the chat, does not write it again. A preview
 * closed in the meantime gets nothing written and is not taken anywhere.
 */
export async function addExcerptToDraft(input: {
  teamId: string
  userId: string
  botId: string
  text: string
  once: string
  stillOpen: () => boolean
}): Promise<'added' | 'lost' | 'busy' | 'gone'> {
  if (adding.has(input.once)) return 'busy'
  adding.add(input.once)
  try {
    const chat = await openChatWithBot(input.teamId, input.botId)

    if (!input.stillOpen()) return 'gone'
    const bot = await privateDestination(input.teamId, input.userId, chat)

    if (!input.stillOpen()) return 'gone'
    if (bot !== input.botId) return 'lost'
    seedChannelComposer(chat, input.text, { append: true })
    setSidebarMode(input.teamId, 0)
    openInApp(
      pageLocationForNavigation(
        emptyNavigation({ kind: 'team', teamId: input.teamId }, 'team.agent', {
          agentSessionId: chat,
        }),
      ).href,
    )

    return 'added'
  } finally {
    adding.delete(input.once)
  }
}
