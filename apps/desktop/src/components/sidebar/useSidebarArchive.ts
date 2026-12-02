import { useCallback, useEffect, useState } from 'react'

import { onChatArchived, onChatUnarchived } from '../../lib/chatArchiveEvents'
import { useArchivedChats } from '../../views/archived-chats/useArchivedChats'

/** The archive's first page, whether it is worth offering, and whether its list is open. */
export type SidebarArchive = ReturnType<typeof useSidebarArchive>

/**
 * Share the first archive page between availability (the Settings menu's
 * "Archive" item shows only with something archived, or when the read failed)
 * and the list that item opens.
 */
export function useSidebarArchive(teamId: string) {
  const archive = useArchivedChats({ teamId, filter: '' })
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
  const show = useCallback(() => {
    setTimeout(() => setOpen(true), 0)
  }, [setOpen])
  const available = archive.items.length > 0 || archive.failed

  // Restoring the last archived chat closes the list; it does not reopen by itself later.
  if (open && !available && !archive.loading) setOpenState(false)

  return {
    archive,
    available,
    open,
    setOpen,
    show,
  }
}
