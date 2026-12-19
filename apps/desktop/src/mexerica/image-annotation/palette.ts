// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type AnnotationSwatch = {
  readonly id: string
  readonly cssVar: string
  readonly lightOutline: boolean
  readonly labelKey: 'Brand orange' | 'Red' | 'Amber' | 'Green' | 'Blue' | 'White' | 'Primary ink'
}

export const ANNOTATION_PALETTE: readonly AnnotationSwatch[] = [
  { id: 'brand', cssVar: '--color-line-brand', lightOutline: true, labelKey: 'Brand orange' },
  { id: 'danger', cssVar: '--color-status-danger', lightOutline: true, labelKey: 'Red' },
  { id: 'warning', cssVar: '--color-status-warning', lightOutline: false, labelKey: 'Amber' },
  { id: 'success', cssVar: '--color-status-success', lightOutline: true, labelKey: 'Green' },
  { id: 'data', cssVar: '--color-data-1', lightOutline: true, labelKey: 'Blue' },
  { id: 'white', cssVar: '--color-avatar-white', lightOutline: false, labelKey: 'White' },
  { id: 'ink', cssVar: '--color-text-primary', lightOutline: true, labelKey: 'Primary ink' },
]

export const DEFAULT_SWATCH_ID = 'brand'
export const LIGHT_OUTLINE_VAR = '--color-avatar-white'
export const DARK_OUTLINE_VAR = '--color-surface-canvas'

/** Converts space- or comma-separated RGB channels (`245, 138, 31`) to `rgb(245, 138, 31)`. */
export function rgbChannelsToCss(raw: string): string {
  const value = raw.trim()

  if (!value) return ''
  if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(value)) {
    const [r, g, b] = value.split(',').map((part) => part.trim())

    return `rgb(${r}, ${g}, ${b})`
  }
  if (/^\d+\s+\d+\s+\d+$/.test(value)) {
    const [r, g, b] = value.split(/\s+/)

    return `rgb(${r}, ${g}, ${b})`
  }

  return value
}

export function resolveTokenColor(varName: string, el?: Element | null): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return `var(${varName})`
  }
  const target = el ?? document.documentElement
  const raw = getComputedStyle(target).getPropertyValue(varName)

  return rgbChannelsToCss(raw) || `var(${varName})`
}

export function swatchById(id: string): AnnotationSwatch {
  return ANNOTATION_PALETTE.find((swatch) => swatch.id === id) ?? ANNOTATION_PALETTE[0]!
}

export function resolveSwatchColors(
  swatchId: string,
  el?: Element | null,
): { color: string; outline: string } {
  const swatch = swatchById(swatchId)

  return {
    color: resolveTokenColor(swatch.cssVar, el),
    outline: resolveTokenColor(swatch.lightOutline ? LIGHT_OUTLINE_VAR : DARK_OUTLINE_VAR, el),
  }
}
