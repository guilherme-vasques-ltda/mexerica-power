import { SourceWatchAction } from './SourceWatch'

import type { DriveChoice } from '../contract'
import type { Session } from '../EditorSession'
import type { WatchProposal } from './contract'

function locateWatchExcerpt(
  { offset, original, version, sequence }: WatchProposal,
  dirty: boolean,
  head: { version: number; sequence?: number },
  area: () => HTMLTextAreaElement | null,
  showText: () => void,
) {
  if (dirty || version !== head.version || sequence !== head.sequence) return false
  showText()
  requestAnimationFrame(() => {
    const field = area()

    if (!field || field.value.slice(offset, offset + original.length) !== original) return
    field.focus()
    field.setSelectionRange(offset, offset + original.length)
  })

  return true
}

export function EditorSourceWatch({
  session,
  teamId,
  wiki,
  agents,
  area,
  showText,
}: {
  session: Session
  teamId: string
  wiki: boolean
  agents: DriveChoice[]
  area: () => HTMLTextAreaElement | null
  showText: () => void
}) {
  const { head, dirty } = session

  if (wiki || head.scope !== 'personal' || !head.canManage) return null

  return (
    <SourceWatchAction
      teamId={teamId}
      userId={head.ownerId}
      currentId={head.id}
      agents={agents}
      onRevision={() => {
        if (!dirty) void session.reload()
      }}
      onLocate={(proposal) => locateWatchExcerpt(proposal, dirty, head, area, showText)}
    />
  )
}
