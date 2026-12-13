import { withoutObjectLinks } from './external-refs.ts'

export const BRAND_NAME = 'Mexerica'
/** The app icon on the public site: authenticators that show a logo (FreeOTP) fetch it; the rest ignore it. */
export const BRAND_ICON_URL = 'https://mexerica.app/assets/apple-touch-icon-180.png'
export const PLUGINS_BRAND_NAME = `${BRAND_NAME} Plugins`
export const downloadPage: { url?: string } = {}

const PLUGINS_PRODUCT_WORD = /(?<![\w./-])Composio(?:(?![\w/-]|\.\w)|(?=-managed\b))/g

export function pluginsBrandText(text: string): string {
  return text.replace(PLUGINS_PRODUCT_WORD, PLUGINS_BRAND_NAME)
}

// The product word on its own, as people read it in an error or notice coming
// from the upstream code. Identifiers merely containing it (`nuphos-tools`,
// `NUPHOS_API_URL`, `api.nuphos.ai`) are wire names the clients key on, so —
// like the desktop's brandText — they are left alone.
const PRODUCT_WORD = /(?<![\w.-])Nuphos(?![\w-]|\.\w)/g

/** Server text with the upstream product word shown as the brand name. */
export function brandText(text: string): string {
  return text.replace(PRODUCT_WORD, BRAND_NAME)
}

/** Every string in an outgoing payload shown with the brand name; keys and non-text values stay. */
export function brandPayload<T>(value: T): T {
  if (typeof value === 'string') return brandText(withoutObjectLinks(value)) as T
  if (Array.isArray(value)) return value.map(brandPayload) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, brandPayload(field)]),
    ) as T
  }

  return value
}
