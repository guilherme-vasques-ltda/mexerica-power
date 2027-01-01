// One screen made ready to send: each `foto:<id>` swapped for its bytes, and the size checked
// after that, against the tunnel's frame.
import { renderMessage } from './device'
import { imageType } from './photos'

import type { ScreenSize } from './device'
import type { Photo } from './photos'

/** A frame is 8 MB; the margin is the envelope around the message. */
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024 - 64 * 1024

/** Only where a page loads something, so the same words in its text stay text. */
const PHOTO = /(\bsrc\s*=\s*["']?|url\(\s*["']?)foto:([\w-]{1,128})/giu
const REMOTE = [
  /\bsrc\s*=\s*["']?(?:https?:)?\/\//iu,
  /url\(\s*["']?(?:https?:)?\/\//iu,
  /<link[^>]*\bhref\s*=\s*["']?(?:https?:)?\/\//iu,
]

export type ReadyScreen =
  { message: string; warnings: { tipo: 'sem_rede'; trecho: string }[] } | { error: string }

export async function prepareScreen(
  html: string,
  size: ScreenSize,
  photos: Photo[],
): Promise<ReadyScreen> {
  const sources = new Map<string, string>()

  for (const [, , id = ''] of html.matchAll(PHOTO)) {
    if (sources.has(id)) continue
    const bytes = await photos
      .find((photo) => photo.id === id)
      ?.read()
      .catch(() => null)
    const type = bytes && imageType(bytes)

    // One answer for every reason, so an id from elsewhere tells nothing.
    if (!bytes || !type) return { error: `foto_indisponivel: ${id}` }
    sources.set(id, `data:${type};base64,${bytes.toString('base64')}`)
  }
  const filled = html.replace(
    PHOTO,
    (_match, before: string, id: string) => before + sources.get(id)!,
  )
  const message = renderMessage(filled, size)

  if (Buffer.byteLength(message) > MAX_MESSAGE_BYTES)
    return { error: 'tela grande demais com as fotos; use fotos menores ou menos fotos' }

  return {
    message,
    warnings: REMOTE.some((remote) => remote.test(html))
      ? [{ tipo: 'sem_rede', trecho: 'endereço da internet não carrega; use foto:<id>' }]
      : [],
  }
}
