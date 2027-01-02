// Box and SVG helpers for table PNG DOM layout walking (adapted from pingdotgg/t3code, MIT).
import { cornerRadius, inlineSvgPaint, isTransparent } from './tablePngPaint.ts'

import type { Box, DrawOp } from './tablePngPaint.ts'

const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

export function buildSvgImageOp(
  svg: SVGSVGElement,
  style: CSSStyleDeclaration,
  alpha: number,
  box: Box,
  scale: number,
  objectUrls: string[],
): DrawOp {
  const clone = svg.cloneNode(true) as SVGSVGElement

  inlineSvgPaint(svg, clone, style)
  const defs = document.createElementNS(svg.namespaceURI, 'defs')
  const copied = new Set<string>()

  for (const use of clone.querySelectorAll('use')) {
    const href = use.getAttribute('href') ?? use.getAttributeNS(XLINK_NAMESPACE, 'href')
    const id = href?.startsWith('#') ? href.slice(1) : null
    const target =
      id && !copied.has(id) && !svg.querySelector(`#${CSS.escape(id)}`)
        ? document.getElementById(id)
        : null

    if (target && id) {
      copied.add(id)
      defs.append(target.cloneNode(true))
    }
  }
  if (copied.size) clone.prepend(defs)
  if (!clone.hasAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${String(box.width)} ${String(box.height)}`)
  }
  clone.setAttribute('width', String(box.width * scale))
  clone.setAttribute('height', String(box.height * scale))
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }),
  )

  objectUrls.push(url)
  const image = new Image()

  image.src = url

  return {
    kind: 'image',
    box,
    image: image.decode().then(
      () => image,
      () => null,
    ),
    alpha,
  }
}

export function pushBoxOps(
  box: Box,
  style: CSSStyleDeclaration,
  alpha: number,
  ops: DrawOp[],
): void {
  if (box.width <= 0 || box.height <= 0) return
  const radius = cornerRadius(style.borderTopLeftRadius, box)

  if (!isTransparent(style.backgroundColor)) {
    ops.push({ kind: 'fill', box, color: style.backgroundColor, radius, alpha })
  }
  const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => ({
    side,
    width:
      style[`border${side}Style`] === 'none' || style[`border${side}Style`] === 'hidden'
        ? 0
        : Number.parseFloat(style[`border${side}Width`]) || 0,
    color: style[`border${side}Color`],
  }))
  const [first] = sides

  if (radius > 0 && sides.every((s) => s.width === first.width && s.color === first.color)) {
    if (first.width > 0 && !isTransparent(first.color)) {
      ops.push({ kind: 'stroke', box, color: first.color, width: first.width, radius, alpha })
    }

    return
  }
  for (const { side, width: lw, color } of sides) {
    if (lw <= 0 || isTransparent(color)) continue
    let edge: Box = { ...box, height: lw }

    if (side === 'Bottom') edge = { ...box, y: box.y + box.height - lw, height: lw }
    else if (side === 'Left') edge = { ...box, width: lw }
    else if (side === 'Right') edge = { ...box, x: box.x + box.width - lw, width: lw }
    ops.push({ kind: 'fill', box: edge, color, radius: 0, alpha })
  }
}
