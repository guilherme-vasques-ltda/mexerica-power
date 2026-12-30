// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import {
  createSurface,
  encodeSurfaceToPng,
  opaqueColor,
  textDirection,
} from '../chat-ui/tablePngPaint.ts'

const WIDTH = 680
const INSET = 36
const LINE = 31
const FONT = '20px system-ui, sans-serif'
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function wrapImageText(text: string, max: number, measure: (line: string) => number) {
  return text.split(/\r?\n/u).flatMap((paragraph) => {
    const lines: string[] = []
    let line = ''

    for (const word of paragraph.split(/\s+/u)) {
      const joined = line ? line + ' ' + word : word

      if (measure(joined) <= max) {
        line = joined
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const { segment } of graphemes.segment(word)) {
        if (line && measure(line + segment) > max) {
          lines.push(line)
          line = ''
        }
        line += segment
      }
    }

    return [...lines, line]
  })
}

export async function renderConclusion(text: string): Promise<Blob> {
  const probe = createSurface(1, 1)

  if (!probe) throw new Error('Canvas unavailable')
  probe.context.font = FONT
  const rows = wrapImageText(
    text,
    WIDTH - INSET * 2,
    (line) => probe.context.measureText(line).width,
  )
  const height = INSET * 2 + rows.length * LINE
  const surface = createSurface(WIDTH * 2, height * 2)

  if (!surface) throw new Error('Canvas unavailable')
  const { context, canvas } = surface

  context.scale(2, 2)
  context.fillStyle = opaqueColor(themes.light, 'surface.sheet')
  context.fillRect(0, 0, WIDTH, height)
  context.fillStyle = opaqueColor(themes.light, 'action.primary')
  context.fillRect(INSET, 23, 23, 3)
  context.fillStyle = opaqueColor(themes.light, 'text.primary')
  context.font = FONT
  context.textBaseline = 'top'
  for (const [index, row] of rows.entries()) {
    const dir = textDirection(row)

    context.direction = dir
    context.textAlign = 'start'
    context.fillText(row, dir === 'rtl' ? WIDTH - INSET : INSET, INSET + index * LINE)
  }
  const blob = await encodeSurfaceToPng(canvas)

  if (!blob) throw new Error('PNG could not be generated')

  return blob
}
