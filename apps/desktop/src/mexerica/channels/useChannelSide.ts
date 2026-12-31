import { useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { useNoRoomBeside } from '../../components/channels/useNoRoomBeside'
import { useChatSummaryDocked } from '../../lib/chatSummaryPanel'

import type { RefObject } from 'react'

const KEY = 'mexerica.channelSideOpen'
/** Below this the conversation would be too tight beside the members, so they open over it. */
const MIN_WIDTH = 840

/** Whether a channel's members are open: beside the conversation as last chosen, or for a look where there is no room. */
export function useChannelSide(frameRef: RefObject<HTMLElement | null>) {
  const narrow = useNoRoomBeside(frameRef, useChatSummaryDocked(usePaneId()), MIN_WIDTH)
  const [beside, setBeside] = useState(() => readLocalStorage(KEY) !== '0')
  const [peek, setPeek] = useState(false)

  return {
    narrow: narrow === true,
    open: narrow === undefined ? false : narrow ? peek : beside,
    setOpen: (next: boolean) => {
      if (narrow) return setPeek(next)
      setBeside(next)
      writeLocalStorage(KEY, next ? '1' : '0')
    },
  }
}
