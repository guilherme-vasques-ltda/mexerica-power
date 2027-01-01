import { createContext } from 'react'

import type { ReactNode } from 'react'

/** What the page around a chat puts in it: a line after the messages, a question above the box. */
export const ChatSlotsContext = createContext<{ line?: ReactNode; question?: ReactNode }>({})
