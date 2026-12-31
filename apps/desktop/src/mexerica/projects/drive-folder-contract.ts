const DRIVE_FOLDER_LIMIT = 1_024

type DriveFolders = { driveFolder?: string; personalDriveFolder?: string }

const isDriveFolder = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= DRIVE_FOLDER_LIMIT

/** The Drive folder a server sent with a project: the team's (MEP-1608), or the reader's own. */
export const driveFoldersOf = (project: {
  driveFolder?: unknown
  personalDriveFolder?: unknown
}): DriveFolders => ({
  ...(isDriveFolder(project.driveFolder) ? { driveFolder: project.driveFolder } : {}),
  ...(isDriveFolder(project.personalDriveFolder)
    ? { personalDriveFolder: project.personalDriveFolder }
    : {}),
})

/** The folder to send: nothing when unchanged, and null, which removes it, only in an update. */
export function driveFolderChange(
  value: unknown,
  updating: boolean,
): { driveFolder?: string | null } {
  if (value === undefined || (value === null && !updating)) return {}
  if (value !== null && !isDriveFolder(value)) throw new Error('Invalid project')

  return { driveFolder: value }
}
