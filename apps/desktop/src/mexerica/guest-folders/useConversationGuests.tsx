import { useState } from 'react'

import { GuestFolderDialog } from './GuestFolderDialog.tsx'
import { useGuestFoldersOffered } from './queries.ts'

import type { WorktreeRecord } from '../project-workspaces/contract.ts'

/**
 * External guests of the open conversation. Offered once it has had an isolated copy, and stays
 * offered after the copy is gone, so an access can always be ended.
 */
export function useConversationGuests({
  teamId,
  sessionId,
  records,
  onOpen,
  onPrepare,
}: {
  teamId: string
  sessionId: string | null
  records: WorktreeRecord[]
  onOpen: () => void
  onPrepare: (sessionId: string, text: string) => void
}) {
  const [openFor, setOpenFor] = useState<string | null>(null)
  const copies = records.filter(
    (record) =>
      !record.forPlan &&
      !record.setId &&
      sessionId &&
      (record.sessionId === sessionId || record.sessionHistory?.includes(sessionId)),
  )
  const offered = useGuestFoldersOffered(teamId, copies.length > 0)
  const open =
    offered && copies.length > 0 && sessionId
      ? () => {
          onOpen()
          setOpenFor(sessionId)
        }
      : undefined
  const dialog = open && openFor === sessionId && sessionId && (
    <GuestFolderDialog
      key={sessionId}
      teamId={teamId}
      sessionId={sessionId}
      copyId={copies.find((copy) => copy.sessionId === sessionId && copy.state === 'ready')?.id}
      onClose={() => setOpenFor(null)}
      onPrepare={(text) => {
        setOpenFor(null)
        onPrepare(sessionId, text)
      }}
    />
  )

  return { open, dialog: dialog || null }
}
