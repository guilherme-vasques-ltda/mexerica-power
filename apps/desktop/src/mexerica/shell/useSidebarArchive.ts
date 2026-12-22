// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { onChatArchived, onChatUnarchived } from '../../lib/chatArchiveEvents'
import { useArchivedChats } from '../../views/archived-chats/useArchivedChats'

/** The archive's first page, whether it is worth offering, and whether its list is open. */
export type SidebarArchive = ReturnType<typeof useSidebarArchive>

/**
 * Share the first archive page between availability (the Settings menu's
 * "Archive" item shows only with something archived, or when the read failed)
 * and the list that item opens. `shown` is whether the team's pages, which hold
 * that list, are on screen: leaving them (for a cloud account, say) closes it.
 */
export function useSidebarArchive(teamId: string, shown = true) {
  const user = useCurrentUser()
  const archive = useArchivedChats({ teamId, userId: user?.id ?? '', filter: '' })
  const { reload } = archive
  const [open, setOpenState] = useState(false)

  // This window's own archives decide whether the entry shows at all.
  useEffect(() => {
    const offArchived = onChatArchived((change) => {
      if (change.teamId === teamId) reload()
    })
    const offUnarchived = onChatUnarchived(reload)

    return () => {
      offArchived()
      offUnarchived()
    }
  }, [teamId, reload])
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      // Agents, auto-archive and other devices archive too: read the list afresh.
      if (next) reload()
    },
    [reload],
  )
  // Opened from a menu item: wait for that menu to close, so its outside
  // press and focus hand-back do not close the list as it opens.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), 0)
  }, [setOpen])

  useEffect(() => () => clearTimeout(timer.current), [])
  const available = archive.items.length > 0 || archive.failed

  // Restoring the last archived chat closes the list; it does not reopen by itself later.
  if (open && !available && !archive.loading) setOpenState(false)
  // Nor does it come back by itself on returning from a scope.
  if (open && !shown) setOpenState(false)

  return {
    archive,
    available,
    open,
    setOpen,
    show,
  }
}
