// What a drawn screen must tell the Agent: a font of the computer used in place of an embedded
// one, text that leaves the screen or is cut, and what was still out of place. Reads what Chromium's
// inspector reports.
import { measure, styleReader } from './layout.ts'
import { looseNumbers, roomForAccents } from './polish.ts'

import type { Snapshot } from './layout.ts'

export type ScreenWarning =
  | { tipo: 'fonte_do_computador'; fonte: string; trecho: string }
  | { tipo: 'emoji'; trecho: string }
  | {
      tipo:
        | 'fora_da_tela'
        | 'cortado'
        | 'acento_encostado'
        | 'numero_longe_do_rotulo'
        | 'traco_retirado'
      trecho: string
    }

export type UsedFont = { familyName: string; isCustomFont: boolean; glyphCount: number }

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu
const EXCERPT = 60
const MAX_WARNINGS = 12

const excerpt = (text: string) => text.replace(/\s+/gu, ' ').trim().slice(0, EXCERPT)

export function fontWarnings(used: { text: string; fonts: UsedFont[] }[]): ScreenWarning[] {
  return used.flatMap(({ text, fonts }) => {
    const emojis = text.match(EMOJI)?.length ?? 0

    return fonts
      .filter((font) => !font.isCustomFont)
      .map((font): ScreenWarning =>
        // The embedded fonts have no emoji: a font that drew no more glyphs than the text has
        // emoji drew only those.
        emojis > 0 && (font.glyphCount <= emojis || /emoji/iu.test(font.familyName))
          ? { tipo: 'emoji', trecho: excerpt(text) }
          : { tipo: 'fonte_do_computador', fonte: font.familyName, trecho: excerpt(text) },
      )
  })
}

/** Past `[start, end]` by more than a line's own overshoot. */
const past = (at: number, size: number, start: number, end: number, slack: number) =>
  at < start - slack || at + size > end + slack

export function layoutWarnings(
  snapshot: Snapshot,
  screen: { width: number; height: number },
): ScreenWarning[] {
  const { strings, documents } = snapshot
  const [document] = documents

  if (!document) return []
  const { nodes, layout, textBoxes } = document
  const layoutOf = new Map(layout.nodeIndex.map((node, at) => [node, at]))
  const style = styleReader(snapshot, document)
  const clips = (value: string | undefined) => Boolean(value) && value !== 'visible'

  return textBoxes.layoutIndex.flatMap((at, box): ScreenWarning[] => {
    const text = excerpt(strings[layout.text[at] ?? -1] ?? '')
    const [x = 0, y = 0, width = 0, height = 0] = textBoxes.bounds[box] ?? []

    if (!text || style(at, 'visibility') === 'hidden' || style(at, 'opacity') === '0') return []
    const slack = height / 4

    if (past(x, width, 0, screen.width, 2) || past(y, height, 0, screen.height, slack))
      return [{ tipo: 'fora_da_tela', trecho: text }]

    for (
      let node = nodes.parentIndex[layout.nodeIndex[at]!] ?? -1;
      node >= 0;
      node = nodes.parentIndex[node] ?? -1
    ) {
      const parent = layoutOf.get(node)
      const name = strings[nodes.nodeName[node] ?? -1]

      // The page and its body are the screen itself, already checked above.
      if (parent === undefined || name === 'HTML' || name === 'BODY') continue
      const [left = 0, top = 0, wide = 0, tall = 0] = layout.bounds[parent] ?? []

      if (
        (clips(style(parent, 'overflow-x')) && past(x, width, left, left + wide, 2)) ||
        (clips(style(parent, 'overflow-y')) && past(y, height, top, top + tall, slack))
      )
        return [{ tipo: 'cortado', trecho: text }]
    }

    return []
  })
}

/** What the tool could not put right by itself: the Agent changes the HTML. */
export function placeWarnings(snapshot: Snapshot): ScreenWarning[] {
  const { lines } = measure(snapshot)

  return [
    ...roomForAccents(lines).map(({ text }) => ({
      tipo: 'acento_encostado' as const,
      trecho: excerpt(text),
    })),
    ...looseNumbers(lines).map((text) => ({
      tipo: 'numero_longe_do_rotulo' as const,
      trecho: excerpt(text),
    })),
  ]
}

/** One of each, and only the first few: enough to say what to fix. */
export function distinct(warnings: ScreenWarning[]): ScreenWarning[] {
  const seen = new Map(
    warnings.map((warning) => [
      warning.tipo === 'fonte_do_computador'
        ? `${warning.tipo}:${warning.fonte}`
        : `${warning.tipo}:${warning.trecho}`,
      warning,
    ]),
  )

  return [...seen.values()].slice(0, MAX_WARNINGS)
}
