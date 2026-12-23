// What a permission of an automation names (MEP-1790), shared with the main process.
export const PERMISSION_KINDS = ['read_folder', 'save_folder', 'open_site'] as const
export type PermissionKind = (typeof PERMISSION_KINDS)[number]
/** Answered by this computer, not by the server: the folder to allow is not here. */
export const FOLDER_NOT_FOUND = 422
/** The server's answer when the automation is no longer what was rehearsed. */
export const AUTOMATION_CHANGED = 412
export type AutomationAction = { kind: PermissionKind; target: string }

/** What a card of a rehearsal may allow for good: one folder or site, only in that automation. */
export type AutomationOffer = AutomationAction & { triggerId: string; basis: string }

/** The offer of an approval request, or nothing when absent or unreadable. */
export function automationOfferField(value: unknown): { automation?: AutomationOffer } {
  const { triggerId, kind, target, basis } = (value ?? {}) as Partial<Record<string, unknown>>
  const known = PERMISSION_KINDS.find((each) => each === kind)

  return typeof triggerId === 'string' &&
    known &&
    typeof target === 'string' &&
    target &&
    typeof basis === 'string'
    ? { automation: { triggerId, kind: known, target, basis } }
    : {}
}
