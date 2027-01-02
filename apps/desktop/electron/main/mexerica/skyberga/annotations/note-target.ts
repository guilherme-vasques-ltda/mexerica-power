// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'

import { sameSurface } from '../safety-gate.ts'
import { findWhere } from '../where.ts'

import { pointLabels } from './layout.ts'

import type { AxSnapshot } from '../ax-resolver.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { OcrLabel } from '../label-match.ts'

type Core = Pick<NonNullable<ReturnType<typeof createDesktopSession>>, 'lookInFront' | 'ocr'>

function named(labels: readonly OcrLabel[], query: string) {
  const folded = query
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
  const matches = findWhere(labels, { query: folded, circle: false, whole: true })
  const unique = matches?.[0]

  return unique && matches?.every(({ rect }) => isDeepStrictEqual(unique.rect, rect))
    ? unique.rect
    : null
}

function referenced(labels: readonly OcrLabel[], text: string) {
  const words = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const phrase = ` ${words(text)} `
  const matches = labels.filter(({ text: title }) => {
    const label = words(title)

    return label.length >= 4 && phrase.includes(` ${label} `)
  })

  return matches.length === 1 ? matches[0]?.rect : undefined
}

export async function noteTarget({
  core,
  window,
  snapshot,
  signal,
  allowed,
  text,
  near,
}: {
  core: Core
  window: Parameters<Core['ocr']>[0]
  snapshot: AxSnapshot
  signal: AbortSignal
  allowed: () => boolean
  text: string
  near?: string
}) {
  const labels = pointLabels(snapshot, true)

  if (!near) return referenced(labels, text)
  const fromControls = named(labels, near)

  if (fromControls) return fromControls
  const still = async () => {
    const fresh = await core.lookInFront(signal)

    return Boolean(
      fresh &&
      allowed() &&
      sameSurface(window, fresh) &&
      isDeepStrictEqual(fresh.windowFrame, snapshot.windowFrame),
    )
  }
  const result = await core.ocr(window, signal, still, true)

  return result.ok && (await still()) ? named(result.labels, near) : null
}
