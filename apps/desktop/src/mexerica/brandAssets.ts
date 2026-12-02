/** Paths of the brand images the Vite plugin copies from `brand/` into `public/mexerica/`. */
export const BRAND_SYMBOL = '/mexerica/logo/mexerica-simbolo.svg'
export const BRAND_APP_ICON = '/mexerica/logo/mexerica-icone.png'

/** The flat logo with the name: brown on light surfaces, cream on dark ones. */
export function brandLogo(theme: 'light' | 'dark'): string {
  return `/mexerica/logo/mexerica-logo-${theme === 'dark' ? 'escuro' : 'claro'}.svg`
}
