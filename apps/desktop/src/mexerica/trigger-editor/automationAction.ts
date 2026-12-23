// What a permission of an automation names (MEP-1790), shared with the main process.
export const PERMISSION_KINDS = ['read_folder', 'save_folder', 'open_site'] as const
export type PermissionKind = (typeof PERMISSION_KINDS)[number]
/** Answered by this computer, not by the server: the folder to allow is not here. */
export const FOLDER_NOT_FOUND = 422
export type AutomationAction = { kind: PermissionKind; target: string }
