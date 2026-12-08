// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export function hexToRgb(hex) {
  const clean = hex.replace(/^#/, '')

  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}`)
  }

  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
    a: 1,
  }
}

function parseRgbAlpha(rawAlpha) {
  if (rawAlpha === '%') return Number.NaN

  return rawAlpha.endsWith('%') ? Number(rawAlpha.slice(0, -1)) / 100 : Number(rawAlpha)
}

export function parseRgb(cssColor) {
  const trimmed = cssColor.trim()
  const lower = trimmed.toLowerCase()
  let prefixLen = 0

  if (lower.startsWith('rgba(')) prefixLen = 5
  else if (lower.startsWith('rgb(')) prefixLen = 4
  if (!prefixLen || !trimmed.endsWith(')')) return null
  const inner = trimmed.slice(prefixLen, -1).trim()

  if (!inner || /^[,/]/.test(inner) || /[,/]$/.test(inner) || /[,/]\s*[,/]/.test(inner)) {
    return null
  }
  const parts = inner.replace(/\//g, ' ').replace(/,/g, ' ').split(/\s+/).filter(Boolean)

  if (parts.length !== 3 && parts.length !== 4) return null
  const rgbNums = parts.slice(0, 3).map(Number)

  if (rgbNums.some((n) => !Number.isFinite(n))) return null
  const alpha = parts.length === 4 ? parseRgbAlpha(parts[3]) : 1

  if (!Number.isFinite(alpha)) return null

  return { r: rgbNums[0], g: rgbNums[1], b: rgbNums[2], a: alpha }
}

export function compositeOver(fg, bg) {
  const alpha = fg.a ?? 1

  if (alpha >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 }

  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  }
}

function linearizeChannel(channel255) {
  const s = channel255 / 255

  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(rgb) {
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  )
}

export function wcagContrast(colorA, colorB) {
  const rgbA = typeof colorA === 'string' ? hexToRgb(colorA) : colorA
  const rgbB = typeof colorB === 'string' ? hexToRgb(colorB) : colorB
  const lumA = relativeLuminance(rgbA)
  const lumB = relativeLuminance(rgbB)
  const hi = Math.max(lumA, lumB)
  const lo = Math.min(lumA, lumB)

  return (hi + 0.05) / (lo + 0.05)
}

export function parseCssDurationMs(raw) {
  if (!raw || typeof raw !== 'string') return Number.NaN
  const parts = raw
    .split(',')
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (parts.length === 0) return Number.NaN
  let maxMs = 0

  for (const part of parts) {
    const match = part.match(/^(-?[\d.]+)(ms|s)$/)

    if (!match) return Number.NaN
    const num = Number(match[1])

    if (!Number.isFinite(num)) return Number.NaN
    const ms = match[2] === 'ms' ? num : num * 1000

    if (ms > maxMs) maxMs = ms
  }

  return maxMs
}
