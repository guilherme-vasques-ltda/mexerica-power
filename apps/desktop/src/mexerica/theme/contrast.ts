// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// WCAG contrast over the same token sources the theme tests read.
import { cssValue, cssVariable, themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

export type Rgb = readonly [number, number, number]
export type ThemeName = keyof typeof themes

function channel(value: number): number {
  const s = value / 255

  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

export function over(color: Rgb, alpha: number, base: Rgb): Rgb {
  const mix = (i: 0 | 1 | 2) => Math.round(color[i] * alpha + base[i] * (1 - alpha))

  return [mix(0), mix(1), mix(2)]
}

export function hex(value: string): Rgb {
  const n = Number.parseInt(value.slice(1), 16)

  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** CSS custom properties declared directly inside the first block whose selector is `selector`. */
export function cssBlock(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`)

  if (start === -1) throw new Error(`missing ${selector}`)
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
  const result = new Map<string, string>()

  for (const line of body.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const at = line.indexOf(':')
    const name = line.slice(0, at).trim()

    if (at > 0 && name.startsWith('--')) result.set(name, line.slice(at + 1).trim())
  }

  return result
}

/** The variables a theme's design tokens define, as CSS holds them. */
export function tokenVariables(theme: ThemeName): Map<string, string> {
  return new Map(
    Object.entries(themes[theme]).map(([name, value]) => [cssVariable(name), cssValue(value)]),
  )
}

/** Resolves `r, g, b`, `r g b` or `var(--x)` to a colour, following references. */
export function resolve(vars: Map<string, string>, name: string, seen = new Set<string>()): Rgb {
  if (seen.has(name)) throw new Error(`cycle at ${name}`)
  seen.add(name)
  const value = vars.get(name)

  if (!value) throw new Error(`missing ${name}`)
  const ref = /^var\((--[\w-]+)\)$/.exec(value)

  if (ref?.[1]) return resolve(vars, ref[1], seen)
  const parts = value.split(/[\s,]+/).map(Number)

  if (parts.length !== 3 || parts.some((p) => !Number.isInteger(p))) {
    throw new Error(`${name} is not a colour: ${value}`)
  }

  return [parts[0], parts[1], parts[2]]
}
