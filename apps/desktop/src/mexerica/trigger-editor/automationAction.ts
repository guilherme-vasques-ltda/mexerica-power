// What a permission of an automation names (MEP-1790), shared with the main process.
export const PERMISSION_KINDS = ['read_folder', 'save_folder', 'open_site'] as const
export type PermissionKind = (typeof PERMISSION_KINDS)[number]
export type AutomationAction = { kind: PermissionKind; target: string }
