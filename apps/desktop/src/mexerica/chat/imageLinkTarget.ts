// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isOriginHostUrl } from '../origin-host-guard.ts'

export const REPLY_IMAGE_URL =
  /^https:\/\/(?:nuphos\.ai|mexerica\.app)\/_reply-images\/([a-f0-9]{24})$/u

const IMAGE_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/iu

/** Reply-image transfer group ID when `href` points at an uploaded chat image. */
export function replyImageGroupId(href: string | undefined): string | null {
  if (!href) return null

  return REPLY_IMAGE_URL.exec(href)?.[1] ?? null
}

/** True when `href` points to an image URL safe to offer a hover preview card for. */
export function isImageFileUrl(href: string | undefined): boolean {
  if (!href) return false
  if (replyImageGroupId(href)) return true
  if (isOriginHostUrl(href)) return false
  if (/^data:image\//iu.test(href)) return true

  try {
    const url = new URL(href)

    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
    if (url.username || url.password) return false

    return IMAGE_EXTENSIONS.test(url.pathname)
  } catch {
    return false
  }
}

/** An SVG from the web is not drawn in the app's own page, so its link has no preview card. */
export function isSvgLink(href: string): boolean {
  if (/^data:/iu.test(href)) return /^data:image\/svg/iu.test(href)

  return URL.canParse(href) && /\.svg$/iu.test(new URL(href).pathname)
}

/** Short file name from an image URL path, or undefined when unavailable. */
export function imageLinkFileName(href: string): string | undefined {
  if (/^data:/iu.test(href)) return undefined
  if (replyImageGroupId(href)) return undefined

  try {
    const name = new URL(href).pathname.split('/').findLast(Boolean)

    return name ? decodeURIComponent(name) : undefined
  } catch {
    return undefined
  }
}

/** Compact image dimension label, e.g. `1440 × 900`. */
export function formatImageDimensions(width: number, height: number): string | undefined {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return undefined

  return `${String(Math.round(width))} × ${String(Math.round(height))}`
}
