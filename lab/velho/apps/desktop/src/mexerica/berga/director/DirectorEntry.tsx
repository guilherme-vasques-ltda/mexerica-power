import { Clapperboard } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useBergaDirector, useBergaDirectorLessons } from '../queries'

import { directorName } from './director-labels'
import { DirectorWindow } from './DirectorWindow'

/**
 * The button that opens the Director mode window. Only a server that announces `director: 1`
 * gets it; an older one shows nothing. Self-contained so any panel can place it.
 */
export function DirectorEntry({
  teamId,
  className,
  onOpenSession,
}: {
  teamId: string
  /** Where the button sits; the wrapper only renders with the button. */
  className?: string
  onOpenSession: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useBergaDirector(teamId)
  const lessons = useBergaDirectorLessons(teamId)
  const [open, setOpen] = useState(false)

  if (!enabled || !userId) return null

  return (
    <span className={className}>
      <Button size="xs" variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Clapperboard aria-hidden className="size-3.5" />
        {directorName()}
      </Button>
      <DirectorWindow
        open={open}
        onClose={() => setOpen(false)}
        teamId={teamId}
        userId={userId}
        lessonsSupported={lessons}
        onOpenSession={(sessionId) => {
          setOpen(false)
          onOpenSession(sessionId)
        }}
      />
    </span>
  )
}
