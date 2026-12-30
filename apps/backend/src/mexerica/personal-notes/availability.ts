import { config } from '@/config'

export function personalNotesEnabled({ teamId, userId }: { teamId: string; userId: string }) {
  const notes = config.mexericaPersonalNotes

  return (
    Boolean(config.auth.jwtSecret) &&
    notes.enabled &&
    (notes.pilot.size === 0 || notes.pilot.has(`${teamId}:${userId}`))
  )
}
