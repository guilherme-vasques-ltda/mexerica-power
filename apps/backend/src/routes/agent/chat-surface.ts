export function chatSurfaceMessage(surface: string): string {
  return `This turn is being read in ${surface}, not in the Nuphos app. Until you write something, the reader has no evidence anyone picked their message up — so open with one short acknowledgement line before your first tool call, as the system prompt describes.`
}
