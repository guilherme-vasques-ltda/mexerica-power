import { createContext } from 'react'

/** Set around a settings section, it draws as one that opens and closes, starting this way. */
export const SectionFold = createContext<'open' | 'closed' | null>(null)
