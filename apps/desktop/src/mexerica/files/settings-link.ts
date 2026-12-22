export const STORAGE_CONNECT_ANCHOR = 'storage-connect'
export const STORAGE_CONNECT_LINK = '/settings/files/storage-connect'

export function openStorageSetupLink(
  href: string,
  teamId: string | null | undefined,
  openSettings: (section: string) => void,
): boolean {
  if (href !== STORAGE_CONNECT_LINK) return false
  if (teamId) openSettings(STORAGE_CONNECT_ANCHOR)

  return true
}
