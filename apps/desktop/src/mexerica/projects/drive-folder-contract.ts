const DRIVE_FOLDER_LIMIT = 1_024

type DriveFolder = { driveFolder?: string }

const isDriveFolder = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= DRIVE_FOLDER_LIMIT

/** The team Drive folder a server sent with a project, if any (MEP-1608). */
export const driveFolderOf = (value: unknown): DriveFolder =>
  isDriveFolder(value) ? { driveFolder: value } : {}

/** The folder to send: nothing when unchanged, and null, which removes it, only in an update. */
export function driveFolderChange(
  value: unknown,
  updating: boolean,
): { driveFolder?: string | null } {
  if (value === undefined || (value === null && !updating)) return {}
  if (value !== null && !isDriveFolder(value)) throw new Error('Invalid project')

  return { driveFolder: value }
}
