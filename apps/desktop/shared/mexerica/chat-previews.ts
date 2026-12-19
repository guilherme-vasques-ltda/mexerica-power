// Shared by the main process and the screens, so it imports nothing.
// Link previews in chat (MEP-1100): the server opens the page a Bot cites and answers on
// /teams/:teamId/mexerica-chat-previews/link; the app never contacts the site. A team may turn
// previews off (/settings); an old server answers 404 and the card keeps the Bot's own title.
export type ChatPreviewSettings = { linkPreviews: boolean }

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

  return body && typeof body.linkPreviews === 'boolean' ? { linkPreviews: body.linkPreviews } : null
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
