import { MessageCircleQuestion } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { PaletteCommand } from '../../components/session-search/paletteCommands'

export const ASK_BERGA_ID = 'mexerica:ask-berga'

/** From how many typed characters the search offers to ask Berga. */
export const ASK_BERGA_MIN = 2

export type AskBerga = {
  /** What Berga's composer gets: everything typed, not the delayed search. */
  text: string
  pending: boolean
  /** The last try found no computer to run Berga: choosing it again connects one. */
  needsComputer: boolean
}

export const ASK_BERGA_COMMAND: PaletteCommand = {
  id: ASK_BERGA_ID,
  label: t('Ask Berga'),
  group: 'Actions',
  icon: MessageCircleQuestion,
}

/**
 * The row Enter opens. Until the person picks one it is the first result, as before Berga was
 * listed; Berga's own row only once the search ended with nothing else (-1 is none yet).
 */
export function selectedRow(
  picked: number | null,
  count: number,
  asksFirst: boolean,
  busy: boolean,
) {
  const last = Math.max(0, count - 1)

  if (picked !== null) return Math.min(picked, last)
  if (!asksFirst) return 0
  if (count > 1) return 1

  return busy ? -1 : 0
}
