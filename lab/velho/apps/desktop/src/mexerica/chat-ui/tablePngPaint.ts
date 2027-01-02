// Low-level Canvas 2D draw operations for table PNG export (adapted from pingdotgg/t3code, MIT).
import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { mexericaLight } from '../theme/lightPalette.ts'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

export type Box = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type DrawOp =
  | { kind: 'fill'; box: Box; color: string; radius: number; alpha: number }
  | { kind: 'stroke'; box: Box; color: string; width: number; radius: number; alpha: number }
  | { kind: 'mark'; box: Box; dash: boolean; alpha: number }
  | {
      kind: 'text'
      text: string
      x: number
      y: number
      font: string
      color: string
      direction: CanvasDirection
      letterSpacing: string
      alpha: number
    }
  | { kind: 'image'; box: Box; image: Promise<CanvasImageSource | null>; alpha: number }
  | { kind: 'clip'; box: Box }
  | { kind: 'unclip' }

export type Surface2D = {
  canvas: HTMLCanvasElement | OffscreenCanvas
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
}

const SVG_PAINT_PROPS = [
  'color',
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
]
const RTL_STRONG = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/
const LTR_LETTER = /[A-Za-z\u00C0-\u02B8]/

export function opaqueColor(theme: Theme, key: string): string {
  if (!Object.prototype.hasOwnProperty.call(theme, key)) {
    throw new Error(`Missing design token for table PNG: ${key}`)
  }
  const value = theme[key]

  return typeof value === 'string' ? value : value.color
}

const DARK_MARK_COLOR = opaqueColor(mexericaLight, 'text.primary')
const LIGHT_MARK_COLOR = opaqueColor(themes.dark, 'text.primary')

export function createSurface(width: number, height: number): Surface2D | null {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')

    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')

    if (context) return { canvas, context }
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')

    if (context) return { canvas, context }
  }

  return null
}

export function encodeSurfaceToPng(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<Blob | null> {
  if ('toBlob' in canvas) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    })
  }

  return canvas.convertToBlob({ type: 'image/png' })
}

export function isTransparent(color: string): boolean {
  return color === 'transparent' || /^rgba\(.*,\s*0\)$/.test(color)
}

export function isOpaque(color: string): boolean {
  return !color.startsWith('rgba(') && !color.includes('/')
}

export function textDirection(text: string): CanvasDirection {
  const rtlIndex = text.search(RTL_STRONG)

  if (rtlIndex < 0) return 'ltr'
  const ltrIndex = text.search(LTR_LETTER)

  return ltrIndex >= 0 && ltrIndex < rtlIndex ? 'ltr' : 'rtl'
}

export function canvasFont(style: CSSStyleDeclaration): string {
  const fontStyle = style.fontStyle.startsWith('oblique') ? 'oblique' : style.fontStyle

  return `${fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
}

export function transformText(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase()
  if (transform === 'lowercase') return text.toLowerCase()
  if (transform === 'capitalize') {
    return text.replace(
      /(^|\s)(\p{L})/gu,
      (_, space: string, letter: string) => space + letter.toUpperCase(),
    )
  }

  return text
}

export function cornerRadius(value: string, box: Box): number {
  const radius = Number.parseFloat(value) || 0

  return value.endsWith('%') ? (Math.min(box.width, box.height) * radius) / 100 : radius
}

export function inlineSvgPaint(
  source: SVGElement,
  target: SVGElement,
  style: CSSStyleDeclaration,
  parent?: CSSStyleDeclaration,
): void {
  for (const prop of SVG_PAINT_PROPS) {
    const value = style.getPropertyValue(prop)

    if (!value || ((prop === 'fill' || prop === 'stroke') && /^url\(/i.test(value))) continue
    if (!parent || value !== parent.getPropertyValue(prop) || source.hasAttribute(prop)) {
      target.style.setProperty(prop, value)
    }
  }
  for (let i = 0; i < source.children.length; i++) {
    const child = source.children[i]
    const copy = target.children[i]

    if (child instanceof SVGElement && copy instanceof SVGElement) {
      inlineSvgPaint(child, copy, getComputedStyle(child), style)
    }
  }
}

export function isReadableImage(image: HTMLImageElement): boolean {
  const probe = createSurface(1, 1)

  if (!probe) return false
  try {
    probe.context.drawImage(image, 0, 0, 1, 1)
    probe.context.getImageData(0, 0, 1, 1)

    return true
  } catch {
    return false
  }
}

function paintFill(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  op: Extract<DrawOp, { kind: 'fill' }>,
  scale: number,
  snap: (value: number) => number,
): void {
  ctx.globalAlpha = op.alpha
  ctx.fillStyle = op.color
  if (op.radius > 0 && typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    ctx.roundRect(op.box.x, op.box.y, op.box.width, op.box.height, op.radius)
    ctx.fill()

    return
  }
  const x = snap(op.box.x)
  const y = snap(op.box.y)

  ctx.fillRect(
    x,
    y,
    Math.max(snap(op.box.x + op.box.width) - x, 1 / scale),
    Math.max(snap(op.box.y + op.box.height) - y, 1 / scale),
  )
}

function paintStroke(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  op: Extract<DrawOp, { kind: 'stroke' }>,
): void {
  const inset = op.width / 2

  ctx.globalAlpha = op.alpha
  ctx.strokeStyle = op.color
  ctx.lineWidth = op.width
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(
      op.box.x + inset,
      op.box.y + inset,
      op.box.width - op.width,
      op.box.height - op.width,
      Math.max(op.radius - inset, 0),
    )
  } else {
    ctx.rect(op.box.x + inset, op.box.y + inset, op.box.width - op.width, op.box.height - op.width)
  }
  ctx.stroke()
}

function paintMark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  op: Extract<DrawOp, { kind: 'mark' }>,
  scale: number,
): void {
  const { x, y, width: w, height: h } = op.box
  const p = ctx.getImageData((x + w / 2) * scale, (y + h / 2) * scale, 1, 1).data
  const luminance = p[0] * 299 + p[1] * 587 + p[2] * 114

  ctx.save()
  ctx.globalAlpha = op.alpha
  ctx.strokeStyle = luminance > 165_000 ? DARK_MARK_COLOR : LIGHT_MARK_COLOR
  ctx.transform(w, 0, 0, h, x, y)
  ctx.lineWidth = Math.max(1.5 / Math.min(w, h), 0.14)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke(new Path2D(op.dash ? 'M.25 .5H.75' : 'M.24 .52L.43 .71L.76 .31'))
  ctx.restore()
}

export function paintOps(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  scale: number,
  ops: readonly DrawOp[],
  images: readonly (CanvasImageSource | null)[],
): void {
  context.textBaseline = 'alphabetic'
  context.textAlign = 'left'
  const snap = (value: number) => Math.round(value * scale) / scale
  let font = ''

  for (const [index, op] of ops.entries()) {
    if (op.kind === 'fill') paintFill(context, op, scale, snap)
    else if (op.kind === 'stroke') paintStroke(context, op)
    else if (op.kind === 'mark') paintMark(context, op, scale)
    else if (op.kind === 'text') {
      context.globalAlpha = op.alpha
      if (op.font !== font) {
        font = op.font
        context.font = op.font
      }
      context.fillStyle = op.color
      if ('direction' in context) context.direction = op.direction
      if ('letterSpacing' in context) {
        ;(context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
          op.letterSpacing
      }
      context.fillText(op.text, op.x, op.y)
    } else if (op.kind === 'image') {
      const image = images[index]

      if (image) {
        context.globalAlpha = op.alpha
        context.drawImage(image, op.box.x, op.box.y, op.box.width, op.box.height)
      }
    } else if (op.kind === 'clip') {
      context.save()
      context.beginPath()
      context.rect(op.box.x, op.box.y, op.box.width, op.box.height)
      context.clip()
    } else {
      context.restore()
      font = ''
    }
  }
}
