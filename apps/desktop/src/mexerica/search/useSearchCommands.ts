import { useMemo } from 'react'

import { matchPaletteCommands } from '../../components/session-search/paletteCommands'

import { ASK_BERGA_COMMAND } from './askBergaCommand'

/** The rows above the results: the question to Berga, when offered, then pages and actions. */
export const useSearchCommands = (
  shown: boolean,
  asksBerga: boolean,
  query: string,
  otherTeams: { id: string; name: string }[],
) =>
  useMemo(() => {
    if (!shown) return []
    const matches = matchPaletteCommands(query, otherTeams)

    return asksBerga ? [ASK_BERGA_COMMAND, ...matches] : matches
  }, [shown, asksBerga, query, otherTeams])
