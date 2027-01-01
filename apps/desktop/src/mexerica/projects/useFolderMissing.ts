import { start } from '../drive/library'
import { useDriveLibrary } from '../drive/useDriveLibrary'

import type { DriveFolderPlace } from './DriveFolderRow'

/** Drive folders are paths: one that was renamed or removed is neither filled nor listed above. */
export function useFolderMissing({ teamId, userId, path, own }: DriveFolderPlace): boolean {
  const at = path.lastIndexOf('/')
  const target = { scope: own ? ('personal' as const) : ('team' as const) }
  const look = { teamId, userId, page: 'team.drive' as const, browseOnly: true }
  const inside = useDriveLibrary({ ...look, location: { ...start('team.drive', path), target } })
  const above = useDriveLibrary({
    ...look,
    location: { ...start('team.drive', path.slice(0, Math.max(at, 0))), target },
  })
  const { rows } = inside

  if (inside.loading || inside.failed || above.loading || above.failed) return false
  if (rows.folders.length || rows.docs.length || rows.files.length) return false

  return !above.rows.folders.includes(path.slice(at + 1))
}
