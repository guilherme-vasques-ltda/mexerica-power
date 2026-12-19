import { createContext } from 'react'

/** The team of the conversation on screen, for blocks that ask the server (link previews). */
export const ChatUiTeamContext = createContext<string | undefined>(undefined)
