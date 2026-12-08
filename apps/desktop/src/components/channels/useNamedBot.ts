// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { setBotDetailsOpen } from '../../lib/botDetailsPanel'

/**
 * How a post names a Bot. In a Bot's own chat its panel is already mounted, so the details just
 * open; a group chat mounts the named Bot's, and each naming is a new value so naming the same Bot
 * again reopens it.
 */
export function useNamedBot(chatBot: string | undefined) {
  const [named, setNamed] = useState<{ bot: string }>()
  const hasChatBot = Boolean(chatBot)
  const openBot = useCallback(
    (bot: string) => {
      if (hasChatBot) setBotDetailsOpen(bot, true)
      else setNamed({ bot })
    },
    [hasChatBot],
  )

  return [named, openBot] as const
}
