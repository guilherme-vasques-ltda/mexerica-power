// The only addresses a crop preview may have. The crop is a picture made on this Mac and kept
// by main; anything that could reach the network, run code or name a file is refused.

/** Main's own closed protocol: one preview, named by 64 hex digits, and nothing after them. */
const CROP_URL = /^skyberga-crop:\/\/preview\/[a-f0-9]{64}$/
/** Pictures only, in the formats main encodes. No SVG: it is a document, not pixels. */
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
/** A blob as a browser names it: the origin that made it, then one UUID, and nothing else. */
const BLOB =
  /^blob:(https?:\/\/[^/?#\s]+)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** A crop is a piece of one screen. Far beyond that, it is not a crop. */
const MAX_LENGTH = 24_000_000

/**
 * The address as it may be drawn, or null. Three shapes pass: main's `skyberga-crop://preview/`
 * followed by 64 hex digits, a `data:image/` of pixels, and a `blob:` whose origin is proven
 * to be this very page's. A page with no web origin of its own (`null`, `file:`) cannot prove
 * that, so there every `blob:` is refused. Nothing else passes: `http:`, `https:`, `file:`,
 * `javascript:`, a path, another host or a query on the crop protocol, or a non-string.
 */
export function safeCropSrc(value: unknown, origin: string | null = pageOrigin()): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return null
  if (CROP_URL.test(value)) return value
  if (value.startsWith('data:')) return DATA_IMAGE.test(value) ? value : null
  const made = BLOB.exec(value)?.[1]

  // `made` is always an `http(s)` origin, so a page whose origin is `null` or `file://` matches none.
  return made !== undefined && made === origin ? value : null
}

function pageOrigin(): string | null {
  const origin = (globalThis as { location?: { origin?: unknown } }).location?.origin

  return typeof origin === 'string' ? origin : null
}

/** Lets go of a preview address. Only a `blob:` holds memory that must be given back. */
export function releaseCropSrc(src: string | null): void {
  if (!src?.startsWith('blob:')) return
  try {
    URL.revokeObjectURL(src)
  } catch {
    // Nothing to give back: the address was already gone.
  }
}
