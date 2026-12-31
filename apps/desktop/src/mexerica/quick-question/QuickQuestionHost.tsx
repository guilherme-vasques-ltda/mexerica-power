import { useEffect, useState } from 'react'

import { onOpenQuickQuestion } from './open.ts'
import { QuickQuestionDialog } from './QuickQuestionDialog'
import { cancelQuickQuestion, quickQuestionScope } from './store.ts'

/** One per pane: opens the dialog for the pane's team while the pane is the active one. */
export function QuickQuestionHost({
  teamId,
  userId,
  active,
}: {
  teamId: string
  userId: string
  active: boolean
}) {
  const scope = quickQuestionScope(teamId, userId)
  const [openFor, setOpenFor] = useState<string>()

  useEffect(() => {
    if (!active) return

    return onOpenQuickQuestion((team) => {
      if (team === teamId) setOpenFor(scope)
    })
  }, [active, teamId, scope])
  // Leaving the team stops its question: no answer is paid for out of sight.
  useEffect(
    () => () => {
      cancelQuickQuestion(scope)
      setOpenFor(undefined)
    },
    [scope],
  )

  if (!teamId || openFor !== scope) return null

  return (
    <QuickQuestionDialog
      key={scope}
      teamId={teamId}
      userId={userId}
      onClose={() => setOpenFor(undefined)}
    />
  )
}
