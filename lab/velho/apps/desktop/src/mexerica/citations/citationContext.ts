// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext, useContext } from 'react'

/** Provides the active conversation's composer draft key to inline cards (e.g. plans). */
export const CitationDraftKeyContext = createContext<string | undefined>(undefined)

export function useCitationDraftKey(): string | undefined {
  return useContext(CitationDraftKeyContext)
}
