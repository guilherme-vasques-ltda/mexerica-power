import { openInApp } from '../../app/workspace/openInApp.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes.ts'
import { DRIVE_LINK } from '../drive/contract.ts'

/** A file of the person's own Drive by its id, so it opens wherever it was moved to. */
export const driveLinkFilterForFile = (userId: string, fileId: string) =>
  DRIVE_LINK + JSON.stringify(['personal', userId, null, fileId])

export function openDriveFile(teamId: string, filter: string) {
  const page = emptyNavigation({ kind: 'team', teamId }, 'team.drive', { filter })

  openInApp(pageLocationForNavigation(page).href)
}
