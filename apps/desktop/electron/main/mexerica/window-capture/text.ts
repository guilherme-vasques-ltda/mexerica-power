// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactAxLabel } from '../skyberga/decision-redaction.ts'

import type { OcrLabel } from '../skyberga/label-match.ts'

const MAX_ITEMS = 200
const MAX_CHARS = 4000
const BULLET_ONLY = /^[\s•●○◦▪▫‣·.‧∙\-*]+$/u

type Line = { y: number; height: number; items: OcrLabel[] }

function keptLabels(labels: readonly OcrLabel[]): OcrLabel[] {
  return labels.filter((label) => {
    const clean = redactAxLabel(label.text).trim()

    return clean.length > 0 && !BULLET_ONLY.test(clean)
  })
}

export function windowText(labels: readonly OcrLabel[]): { text: string; count: number } {
  const sorted = keptLabels(labels).toSorted((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  const lines: Line[] = []

  for (const label of sorted) {
    const key = label.rect.y + label.rect.height / 2
    const last = lines.at(-1)
    const tolerance = Math.max(label.rect.height, last?.height ?? 0) / 2

    if (last && Math.abs(key - last.y) <= tolerance) {
      last.items.push(label)
      last.height = Math.max(last.height, label.rect.height)
    } else lines.push({ y: key, height: label.rect.height, items: [label] })
  }

  const out: string[] = []
  let count = 0
  let chars = 0

  for (const line of lines) {
    const items = line.items
      .toSorted((a, b) => a.rect.x - b.rect.x)
      .map((label) => redactAxLabel(label.text).trim())
    const text = items.join(' ')

    if (count + items.length > MAX_ITEMS) break
    const separator = out.length > 0 ? 1 : 0

    if (chars + separator + text.length > MAX_CHARS) {
      const room = MAX_CHARS - chars - separator

      if (room > 0) {
        out.push(text.slice(0, room))
        count += items.length
      }
      break
    }
    out.push(text)
    count += items.length
    chars += separator + text.length
  }

  return { text: out.join('\n'), count }
}
