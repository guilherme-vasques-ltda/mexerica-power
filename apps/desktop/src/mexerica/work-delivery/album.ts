import type { WorkImage } from '../../../shared/mexerica/work-images.ts'

export function albumBySource(images: readonly WorkImage[], now: number) {
  const sources = new Map<string, WorkImage[]>()
  const seen = new Set<string>()

  for (const image of images) {
    const key = imageIdentity(image)

    if (seen.has(key) || Date.parse(image.expiresAt) <= now) continue
    seen.add(key)
    const source = sources.get(image.sessionId) ?? []

    source.push(image)
    sources.set(image.sessionId, source)
  }

  return [...sources.values()]
}

export type AlbumVisit = { first: number; seen: Record<string, number> }

function imageIdentity(image: WorkImage) {
  return JSON.stringify([image.groupId, image.id])
}

export function parseAlbumVisit(raw: string | null): AlbumVisit | null {
  try {
    const value = raw === null ? null : (JSON.parse(raw) as AlbumVisit | null)

    return value &&
      Number.isFinite(value.first) &&
      value.seen &&
      typeof value.seen === 'object' &&
      !Array.isArray(value.seen)
      ? value
      : null
  } catch {
    return null
  }
}

export function imageIsNew(image: WorkImage, visit: AlbumVisit | null) {
  return (
    visit !== null &&
    Date.parse(image.receivedAt) > visit.first &&
    !Object.hasOwn(visit.seen, imageIdentity(image))
  )
}

export function recordAlbumPage(
  visit: AlbumVisit | null,
  images: readonly WorkImage[],
  at: number,
): AlbumVisit {
  const seen = Object.fromEntries(
    Object.entries(visit?.seen ?? {}).filter(([, expiry]) => expiry > at),
  )

  for (const image of images) {
    const expiry = Date.parse(image.expiresAt)

    if (expiry > at) seen[imageIdentity(image)] = expiry
  }

  return { first: visit?.first ?? at, seen }
}
