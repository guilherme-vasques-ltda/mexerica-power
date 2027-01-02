// Adapted from pingdotgg/t3code (MIT) tablePng.ts for Mexerica chat tables.
// Draws a rendered table onto a 2D canvas from computed layout in one DOM read pass.
import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { graphite, porcelain } from '../theme/classicPalettes.ts'
import { mexericaLight } from '../theme/lightPalette.ts'

import { parseThemeKey, readDocumentThemeKey } from './mermaidTheme.ts'
import {
  createSurface,
  encodeSurfaceToPng,
  isOpaque,
  isTransparent,
  opaqueColor,
  paintOps,
} from './tablePngPaint.ts'
import { collectTableDrawOps } from './tablePngWalk.ts'

import type { MermaidThemeKey } from './mermaidTheme.ts'

export const TABLE_PNG_MARGIN = 16
export const TABLE_PNG_MAX_SCALE = 3
export const TABLE_PNG_MAX_CANVAS_AREA = 16_777_216
export const TABLE_PNG_MAX_CANVAS_SIDE = 16_384

/** Computes a safe canvas scale clamped by max scale, side length, and total pixel area. */
export function computeTableCanvasScale(width: number, height: number, dpr = 1): number {
  if (width <= 0 || height <= 0) return 1

  return Math.min(
    Math.max(dpr || 1, 1),
    TABLE_PNG_MAX_SCALE,
    TABLE_PNG_MAX_CANVAS_SIDE / width,
    TABLE_PNG_MAX_CANVAS_SIDE / height,
    Math.sqrt(TABLE_PNG_MAX_CANVAS_AREA / (width * height)),
  )
}

/** Returns the active theme/style `surface.sheet` token as the table PNG backdrop fallback. */
export function resolveTableBackdropFallback(themeKey?: MermaidThemeKey): string {
  const { style, mode } = parseThemeKey(themeKey ?? readDocumentThemeKey())
  const palette =
    style === 'classic'
      ? mode === 'light'
        ? porcelain
        : graphite
      : mode === 'light'
        ? mexericaLight
        : themes.dark

  return opaqueColor(palette, 'surface.sheet')
}

function collectBackdrops(table: HTMLTableElement): string[] {
  const backdrops: string[] = []

  for (let element = table.parentElement; element; element = element.parentElement) {
    const color = getComputedStyle(element).backgroundColor

    if (isTransparent(color)) continue
    backdrops.push(color)
    if (isOpaque(color)) break
  }

  return backdrops
}

/** Renders a connected `<table>` element and its backdrop onto a PNG `Blob`. */
export async function renderTablePng(table: HTMLTableElement): Promise<Blob> {
  if (!table.isConnected) throw new Error('The table left the page before it was drawn.')
  const bounds = table.getBoundingClientRect()

  if (bounds.width <= 0 || bounds.height <= 0) {
    throw new Error('The table has no visible dimensions to render.')
  }

  const width = bounds.width + TABLE_PNG_MARGIN * 2
  const height = bounds.height + TABLE_PNG_MARGIN * 2
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  const scale = computeTableCanvasScale(width, height, dpr)
  const surface = createSurface(
    Math.max(1, Math.floor(width * scale)),
    Math.max(1, Math.floor(height * scale)),
  )

  if (!surface) throw new Error('A canvas is unavailable for the table image.')
  const { canvas, context } = surface
  const backdrops = collectBackdrops(table)
  const { blockOps, contentOps, objectUrls } = collectTableDrawOps(
    table,
    context,
    bounds.left - TABLE_PNG_MARGIN,
    bounds.top - TABLE_PNG_MARGIN,
    scale,
  )

  try {
    const images = await Promise.all(
      contentOps.map((op) => (op.kind === 'image' ? op.image : Promise.resolve(null))),
    )

    context.fillStyle = resolveTableBackdropFallback()
    context.fillRect(0, 0, canvas.width, canvas.height)
    for (const color of backdrops.toReversed()) {
      context.fillStyle = color
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.scale(scale, scale)
    paintOps(context, scale, blockOps, [])
    paintOps(context, scale, contentOps, images)

    const blob = await encodeSurfaceToPng(canvas)

    if (!blob) throw new Error('The table image could not be encoded.')

    return blob
  } finally {
    for (const url of objectUrls) URL.revokeObjectURL(url)
  }
}
