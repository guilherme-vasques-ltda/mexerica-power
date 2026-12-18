// Single-pass DOM layout reader for table PNG export (adapted from pingdotgg/t3code, MIT).
import { buildSvgImageOp, pushBoxOps } from './tablePngBox.ts'
import { canvasFont, isReadableImage, textDirection, transformText } from './tablePngPaint.ts'

import type { Box, DrawOp } from './tablePngPaint.ts'

const UNBOUNDED = 1e6
const PRESERVED_SPACES = /^(?:pre|pre-wrap|break-spaces)$/

type Scope = {
  readonly style: CSSStyleDeclaration
  readonly alpha: number
  readonly inline: boolean
  readonly decorations: readonly CSSStyleDeclaration[]
}

export type CollectedTableOps = {
  blockOps: DrawOp[]
  contentOps: DrawOp[]
  objectUrls: string[]
}

export function collectTableDrawOps(
  table: HTMLTableElement,
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  originX: number,
  originY: number,
  scale: number,
): CollectedTableOps {
  const blockOps: DrawOp[] = []
  const contentOps: DrawOp[] = []
  const objectUrls: string[] = []
  const range = document.createRange()
  const fontMetrics = new Map<string, { ascent: number; descent: number }>()
  const toBox = (r: DOMRect): Box => ({
    x: r.left - originX,
    y: r.top - originY,
    width: r.width,
    height: r.height,
  })
  const metricsFor = (font: string) => {
    let metrics = fontMetrics.get(font)

    if (!metrics) {
      context.font = font
      const m = context.measureText('x')

      metrics = { ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent }
      fontMetrics.set(font, metrics)
    }

    return metrics
  }
  const baselineIn = (rect: DOMRect, font: string) => {
    const { ascent, descent } = metricsFor(font)

    return rect.top - originY + (rect.height - ascent - descent) / 2 + ascent
  }
  const pushText = (text: string, rect: DOMRect, scope: Scope, direction?: CanvasDirection) => {
    const font = canvasFont(scope.style)

    contentOps.push({
      kind: 'text',
      text: transformText(text, scope.style.textTransform),
      x: rect.left - originX,
      y: baselineIn(rect, font),
      font,
      color: scope.style.color,
      direction: direction ?? (scope.style.direction === 'rtl' ? 'rtl' : 'ltr'),
      letterSpacing: scope.style.letterSpacing === 'normal' ? '0px' : scope.style.letterSpacing,
      alpha: scope.alpha,
    })
  }
  const pushDecorations = (rects: DOMRectList, scope: Scope) => {
    if (!scope.decorations.length) return
    const font = canvasFont(scope.style)
    const fontSize = Number.parseFloat(scope.style.fontSize) || 16
    const { ascent } = metricsFor(font)

    for (const dec of scope.decorations) {
      const thickness = Math.max(1, Number.parseFloat(dec.textDecorationThickness) || fontSize / 16)

      for (const rect of rects) {
        const baseline = baselineIn(rect, font)

        for (const line of dec.textDecorationLine.split(' ')) {
          let y: number | null = null

          if (line === 'underline') y = baseline + fontSize * 0.1
          else if (line === 'line-through') y = baseline - fontSize * 0.28
          else if (line === 'overline') y = baseline - ascent
          if (y !== null) {
            contentOps.push({
              kind: 'fill',
              box: {
                x: rect.left - originX,
                y: y - thickness / 2,
                width: rect.width,
                height: thickness,
              },
              color: dec.textDecorationColor,
              radius: 0,
              alpha: scope.alpha,
            })
          }
        }
      }
    }
  }
  const visitText = (node: Text, scope: Scope) => {
    if (scope.style.visibility !== 'visible') return
    const start = node.data.search(/\S/)

    if (start < 0) return
    const end = node.data.trimEnd().length

    range.setStart(node, start)
    range.setEnd(node, end)
    const rects = range.getClientRects()

    if (!rects.length) return
    const slice = node.data.slice(start, end)
    const text = PRESERVED_SPACES.test(scope.style.whiteSpace)
      ? slice
      : slice.replace(/[ \t\n\r\f]+/g, ' ')

    if (rects.length === 1 && !/[\t\n\r\f]/.test(text)) {
      pushText(text, rects[0], scope, textDirection(text))
    } else {
      for (const match of slice.matchAll(/\S+/g)) {
        range.setStart(node, start + match.index)
        range.setEnd(node, start + match.index + match[0].length)
        const wordRect = range.getClientRects()[0]

        if (wordRect) pushText(match[0], wordRect, scope, textDirection(match[0]))
      }
    }
    pushDecorations(rects, scope)
  }
  const visitElement = (element: Element, parent: Scope | null) => {
    const style = getComputedStyle(element)
    const clipRect = style.getPropertyValue('clip')

    if (
      style.display === 'none' ||
      style.clipPath !== 'none' ||
      (clipRect !== '' && clipRect !== 'auto')
    )
      return
    const alpha = (parent?.alpha ?? 1) * (Number.parseFloat(style.opacity) || 0)

    if (alpha <= 0) return
    const visible = style.visibility === 'visible'

    if (element instanceof SVGSVGElement) {
      const box = toBox(element.getBoundingClientRect())

      if (visible && box.width > 0 && box.height > 0) {
        contentOps.push(buildSvgImageOp(element, style, alpha, box, scale, objectUrls))
      }

      return
    }
    if (element instanceof SVGElement) return
    if (element instanceof HTMLImageElement) {
      if (visible && element.complete && element.naturalWidth > 0) {
        contentOps.push({
          kind: 'image',
          box: toBox(element.getBoundingClientRect()),
          image: Promise.resolve(isReadableImage(element) ? element : null),
          alpha,
        })
      }

      return
    }
    if (
      element instanceof HTMLInputElement &&
      element.type === 'checkbox' &&
      style.appearance !== 'none'
    ) {
      const box = toBox(element.getBoundingClientRect())

      if (!visible || Math.min(box.width, box.height) <= 0) return
      const radius = Math.max(2, Math.min(box.width, box.height) * 0.18)

      if (element.checked || element.indeterminate) {
        const color = style.accentColor !== 'auto' ? style.accentColor : style.color

        contentOps.push(
          { kind: 'fill', box, color, radius, alpha },
          { kind: 'mark', box, dash: element.indeterminate, alpha },
        )
      } else {
        contentOps.push({ kind: 'stroke', box, color: style.color, width: 1, radius, alpha })
      }

      return
    }
    const inline = (parent?.inline ?? false) || style.display.startsWith('inline')

    if (visible) {
      for (const rect of element.getClientRects())
        pushBoxOps(toBox(rect), style, alpha, inline ? contentOps : blockOps)
    }
    const clipsX = style.overflowX !== 'visible'
    const clipsY = style.overflowY !== 'visible'

    if (clipsX || clipsY) {
      const box = toBox(element.getBoundingClientRect())
      const bw = (side: 'Left' | 'Top' | 'Right' | 'Bottom') =>
        Number.parseFloat(style[`border${side}Width`]) || 0
      const clip: Box = {
        x: clipsX ? box.x + bw('Left') : -UNBOUNDED,
        y: clipsY ? box.y + bw('Top') : -UNBOUNDED,
        width: clipsX ? box.width - bw('Left') - bw('Right') : UNBOUNDED * 2,
        height: clipsY ? box.height - bw('Top') - bw('Bottom') : UNBOUNDED * 2,
      }

      blockOps.push({ kind: 'clip', box: clip })
      contentOps.push({ kind: 'clip', box: clip })
    }
    const scope: Scope = {
      style,
      alpha,
      inline,
      decorations:
        style.textDecorationLine === 'none'
          ? (parent?.decorations ?? [])
          : [...(parent?.decorations ?? []), style],
    }

    for (const child of element.childNodes) {
      if (child instanceof Element) visitElement(child, scope)
      else if (child instanceof Text) visitText(child, scope)
    }
    if (clipsX || clipsY) {
      blockOps.push({ kind: 'unclip' })
      contentOps.push({ kind: 'unclip' })
    }
  }

  visitElement(table, null)

  return { blockOps, contentOps, objectUrls }
}
