// Shared by the main process and the screens, so it imports nothing.
// Link previews in chat (MEP-1100): the server opens the page a Bot cites and answers on
// /teams/:teamId/mexerica-chat-previews/link; the app never contacts the site. A team may turn
// previews off (/settings); an old server answers 404 and the card keeps the Bot's own title.
// Maps in chat (MEP-1101) are drawn by the same server (/map) from map tiles it reads itself; a
// server older than maps has no `maps` switch, and the card then shows only the list of places.
// Visuals in answers: a server older than the `visuals` switch has none to show.
export type ChatPreviewSettings = { linkPreviews: boolean; maps?: boolean; visuals?: boolean }

export type FetchedLinkPreview = {
  url: string
  title?: string
  description?: string
  siteName?: string
  /** A `data:image/...;base64,` URL the server checked; nothing is loaded from the site. */
  image?: string
}

export type LinkPreviewAnswer = { enabled: boolean; preview: FetchedLinkPreview | null }

const IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const MAX_IMAGE_LENGTH = 720_000

const record = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null

function text(raw: unknown, max: number): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, max) : undefined
}

export function parseChatPreviewSettings(raw: unknown): ChatPreviewSettings | null {
  const body = record(raw)

  if (!body || typeof body.linkPreviews !== 'boolean') return null

  return {
    linkPreviews: body.linkPreviews,
    ...(typeof body.maps === 'boolean' ? { maps: body.maps } : {}),
    ...(typeof body.visuals === 'boolean' ? { visuals: body.visuals } : {}),
  }
}

/** The switches to change, only those given and only as booleans. */
export function chatPreviewSettingsPatch(raw: unknown): Partial<ChatPreviewSettings> {
  const body = record(raw) ?? {}

  return {
    ...(typeof body.linkPreviews === 'boolean' ? { linkPreviews: body.linkPreviews } : {}),
    ...(typeof body.maps === 'boolean' ? { maps: body.maps } : {}),
    ...(typeof body.visuals === 'boolean' ? { visuals: body.visuals } : {}),
  }
}

export type MapPinRequest = { lat: number; lng: number; label: string }

export type FetchedStaticMap = {
  /** A `data:image/svg+xml;base64,` image the server drew; it loads nothing else. */
  image: string
  width: number
  height: number
  zoom: number
  attribution: string
}

export type StaticMapAnswer = { enabled: boolean; map: FetchedStaticMap | null }

const SVG_IMAGE = /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/

/** The same as @mexerica/chat-ui's MAX_MAP_IMAGE_LENGTH (a test keeps them equal). */
export const MAX_MAP_IMAGE_LENGTH = 4_000_000

const dimension = (raw: unknown, max: number) =>
  typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= max ? raw : null

/** The server's map; anything else reads as none. */
export function parseStaticMapAnswer(raw: unknown): StaticMapAnswer | null {
  const body = record(raw)

  if (!body || typeof body.enabled !== 'boolean') return null
  const map = record(body.map)

  if (!body.enabled || !map) return { enabled: body.enabled, map: null }
  const width = dimension(map.width, 2048)
  const height = dimension(map.height, 2048)
  const zoom = dimension(map.zoom, 18)
  const attribution = text(map.attribution, 120)

  if (
    typeof map.image !== 'string' ||
    map.image.length > MAX_MAP_IMAGE_LENGTH ||
    !SVG_IMAGE.test(map.image) ||
    !width ||
    !height ||
    !zoom ||
    !attribution
  )
    return { enabled: true, map: null }

  return { enabled: true, map: { image: map.image, width, height, zoom, attribution } }
}

/** The server's answer for `url`; anything else, or a preview of another link, reads as none. */
export function parseLinkPreviewAnswer(raw: unknown, url: string): LinkPreviewAnswer | null {
  const body = record(raw)

  if (!body || typeof body.enabled !== 'boolean') return null
  const preview = record(body.preview)

  if (!body.enabled || !preview || preview.url !== url)
    return { enabled: body.enabled, preview: null }
  const image =
    typeof preview.image === 'string' &&
    preview.image.length <= MAX_IMAGE_LENGTH &&
    IMAGE.test(preview.image)
      ? preview.image
      : undefined
  const title = text(preview.title, 120)
  const description = text(preview.description, 500)
  const siteName = text(preview.siteName, 80)

  return {
    enabled: true,
    preview: {
      url,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(siteName ? { siteName } : {}),
      ...(image ? { image } : {}),
    },
  }
}
