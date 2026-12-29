import type { WorkImage } from '../../../shared/mexerica/work-images.ts'

export function albumBySource(images: readonly WorkImage[], now: number) {
  const sources = new Map<string, WorkImage[]>()
  const seen = new Set<string>()

  for (const image of images) {
    const key = JSON.stringify([image.groupId, image.id])

    if (seen.has(key) || Date.parse(image.expiresAt) <= now) continue
    seen.add(key)
    const source = sources.get(image.sessionId) ?? []

    source.push(image)
    sources.set(image.sessionId, source)
  }

  return [...sources.values()]
}

export function imageIsNew(receivedAt: string, lastVisit: string | null) {
  return lastVisit !== null && Date.parse(receivedAt) > Date.parse(lastVisit)
}
