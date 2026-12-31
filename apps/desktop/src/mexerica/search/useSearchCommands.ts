import { useMemo } from 'react'

import { matchPaletteCommands } from '../../components/session-search/paletteCommands'
import { launcherMatchRank } from '../../lib/launcherMatch.ts'
import { QUICK_QUESTION_COMMAND } from '../quick-question/command.ts'

import { ASK_BERGA_COMMAND } from './askBergaCommand'

/** The rows above the results: the question to Berga, when offered, then pages and actions. */
export const useSearchCommands = (
  shown: boolean,
  asksBerga: boolean,
  query: string,
  otherTeams: { id: string; name: string }[] | undefined,
  quickQuestion: boolean,
) =>
  useMemo(() => {
    if (!shown) return []
    const matches = matchPaletteCommands(query, otherTeams)

    if (quickQuestion && launcherMatchRank(QUICK_QUESTION_COMMAND.label, query) !== null)
      if (query.trim()) matches.unshift(QUICK_QUESTION_COMMAND)

    return asksBerga ? [ASK_BERGA_COMMAND, ...matches] : matches
  }, [shown, asksBerga, query, otherTeams, quickQuestion])
