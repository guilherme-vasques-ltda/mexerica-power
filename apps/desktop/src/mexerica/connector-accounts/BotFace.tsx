import { ChatIcon } from '../../components/channels/channelParts'

import type { OwnBot } from './types'

export function BotFace({ bot }: { bot: OwnBot }) {
  return (
    <ChatIcon
      size={24}
      title={bot.title}
      faces={[
        {
          id: bot.sessionId,
          name: bot.title,
          agent: {
            ...(bot.avatar && { avatar: bot.avatar }),
            ...(bot.avatarBackground && { avatarBackground: bot.avatarBackground }),
          },
        },
      ]}
    />
  )
}
