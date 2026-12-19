/**
 * The services people look for most, first on the Connectors grid before the categories: native
 * cards by their key, Mexerica Plugins services by their slug. The first few the grid has show.
 */
export const POPULAR_KEYS = [
  'gmail',
  'googlecalendar',
  'whatsapp',
  'googledrive',
  'slack',
  'notion',
  'github',
  'googlesheets',
  'hubspot',
  'linear',
  'zoom',
  'figma',
] as const

/** How many cards the popular row and each category show on the first look. */
export const FIRST_LOOK = 8

/** The popular cards found, in the popular order, at most `FIRST_LOOK`. */
export function popularCards<C extends { key: string }>(cards: readonly C[]): C[] {
  const rank = (card: C) => POPULAR_KEYS.indexOf(card.key.replace(/^plugins-/u, '') as never)
  const seen = new Set<number>()

  return cards
    .filter((card) => {
      const at = rank(card)

      if (at < 0 || seen.has(at)) return false
      seen.add(at)

      return true
    })
    .toSorted((a, b) => rank(a) - rank(b))
    .slice(0, FIRST_LOOK)
}
