import { useEffect, useRef, useState } from 'react'

import { consumeChannelSeed, seedChannelComposer, useChannelSeed } from './channelSeed'

import type { CarriedSeed } from './channelSeed'

/**
 * What waits for the composer of one view of a chat. A message that fails goes back to the view it
 * was sent from, never to another open view of the chat; with that view gone, it waits for the chat.
 */
export function useChannelViewSeed(channelId: string) {
  const [view] = useState(() => crypto.randomUUID())
  const mounted = useRef(false)
  const failed = useChannelSeed(view)
  const asked = useChannelSeed(channelId)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  return {
    seed: failed ?? asked,
    consume: () => consumeChannelSeed(failed ? view : channelId),
    giveBack: (text: string, carried?: CarriedSeed) =>
      seedChannelComposer(mounted.current ? view : channelId, text, { ...carried, append: true }),
  }
}
