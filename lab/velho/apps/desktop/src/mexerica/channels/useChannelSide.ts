import { useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { usePaneId, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useNoRoomBeside } from '../../components/channels/useNoRoomBeside'
import { useChatSummaryDocked } from '../../lib/chatSummaryPanel'

import type { RefObject } from 'react'

const KEY = 'mexerica.channelSideOpen'
/** Below this the conversation would be too tight beside the members, so they open over it. */
const MIN_WIDTH = 840

/** Whether a channel's members are open: beside the conversation as last chosen, or for a look where there is no room. */
export function useChannelSide(frameRef: RefObject<HTMLElement | null>) {
  const pane = useWorkspacePane()
  const narrow = useNoRoomBeside(frameRef, useChatSummaryDocked(usePaneId()), MIN_WIDTH)
  const [beside, setBeside] = useState(() => readLocalStorage(KEY) !== '0')
  const [peek, setPeek] = useState(false)
  // The conversation alone: `list` when the sidebar was closed for it, to open again after.
  const [alone, setAlone] = useState<{ list: boolean }>()
  const leave = () => {
    if (alone?.list && pane?.sidebarCollapsed) pane.toggleSidebarCollapsed()
    setAlone(undefined)
  }

  return {
    narrow: narrow === true,
    open: narrow === undefined ? false : narrow ? peek : beside && !alone,
    setOpen: (next: boolean) => {
      if (next && alone) leave()
      if (narrow) return setPeek(next)
      setBeside(next)
      writeLocalStorage(KEY, next ? '1' : '0')
    },
    alone: alone !== undefined && pane?.sidebarCollapsed === true,
    /** Absent in a split, where the other conversation keeps its place. */
    toggleAlone:
      pane && !pane.split
        ? () => {
            if (alone && pane.sidebarCollapsed) return leave()
            setAlone({ list: !pane.sidebarCollapsed })
            if (!pane.sidebarCollapsed) pane.toggleSidebarCollapsed()
          }
        : undefined,
  }
}
