// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext } from 'react'

import type { NotesScope } from './contract'

export type OpenSummaryDraft = (sessionId: string, teamId: string, prompt: string) => void

export const SavedPageSummaryContext = createContext<{
  scope: NotesScope
  openDraft: OpenSummaryDraft
} | null>(null)
