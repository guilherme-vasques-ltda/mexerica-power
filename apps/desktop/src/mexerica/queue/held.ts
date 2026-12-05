// Which waiting messages this app holds in full (MEP-162). A message read back
// from the server queue carries only a preview of its text and none of its
// files, so sending it into the turn from here would drop the rest.
const previewOnly = new Set<string>()

/** A waiting message rebuilt from the server's preview, not from what this app sent. */
export function fromServerPreview<T extends { id: string }>(item: T): T {
  previewOnly.add(item.id)

  return item
}

/** Whether this app has the whole message to send it now. */
export function heldInFull(id: string): boolean {
  return !previewOnly.has(id)
}
